import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import { syncTransactionsWithDB } from "@/lib/supabase/transactions";
import { saveInvestmentsInDB } from "@/lib/supabase/investments";
import { saveLoansInDB } from "@/lib/supabase/loans";
import { computeFingerprint } from "@/lib/business/fingerprint";
import { normalizeDate } from "@/lib/formatters/date";
import { parseAmount } from "@/lib/parsers/amount-parser";
import { extractPartyMatchKey, sanitizePartyKey } from "@/lib/business/party-match-key";
import { resolvePartyName } from "@/lib/business/party-resolver";
import { cleanUTR } from "@/lib/business/utr-refiner";
import { Transaction } from "@/types/transaction";

export async function POST(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    // S7 fix: Guard maximum request body size (25 MB limit)
    const contentLength = req.headers.get("content-length");
    const MAX_BACKUP_SIZE_BYTES = 25 * 1024 * 1024;
    if (contentLength && parseInt(contentLength, 10) > MAX_BACKUP_SIZE_BYTES) {
      return NextResponse.json({ error: "Backup file is too large (max 25 MB)" }, { status: 413 });
    }

    const backup = await req.json();
    if (!backup) {
      return NextResponse.json({ error: "Empty or invalid JSON payload received" }, { status: 400 });
    }

    let rawTransactions: any[] = [];
    let rawParties: any = null;
    let rawMappings: any = null;

    if (Array.isArray(backup)) {
      rawTransactions = backup;
    } else if (typeof backup === "object") {
      if (Array.isArray(backup.transactions)) {
        rawTransactions = backup.transactions;
      } else if (Array.isArray(backup.data)) {
        rawTransactions = backup.data;
      } else if (Array.isArray(backup.rows)) {
        rawTransactions = backup.rows;
      } else if (Array.isArray(backup.items)) {
        rawTransactions = backup.items;
      } else if (backup.transactions && typeof backup.transactions === "object") {
        rawTransactions = Object.values(backup.transactions);
      }

      rawParties =
        backup.stored_party_names ||
        backup.stored_parties ||
        backup.storedParties ||
        backup.parties ||
        backup.party_names ||
        backup.partyNames;
      rawMappings =
        backup.party_mappings ||
        backup.partyMappings ||
        backup.mappings;
    }

    // 1. Safely restore stored parties (supports arrays or dictionary objects)
    const storedPartiesSet = new Set<string>();
    if (Array.isArray(rawParties)) {
      rawParties.forEach((p) => {
        const val = typeof p === "object" && p ? p.name || p.party_name || "" : String(p || "");
        if (val.trim()) storedPartiesSet.add(val.trim());
      });
    } else if (rawParties && typeof rawParties === "object") {
      Object.entries(rawParties).forEach(([k, v]) => {
        if (typeof v === "string" && v.trim() && isNaN(Number(v))) storedPartiesSet.add(v.trim());
        else if (k.trim() && isNaN(Number(k))) storedPartiesSet.add(k.trim());
      });
    }

    // 2. Safely restore party mappings (supports array of objects or dictionary key-value map)
    const partyMappings: { match_key: string; party_name: string }[] = [];
    if (Array.isArray(rawMappings)) {
      rawMappings.forEach((m) => {
        if (m && typeof m === "object" && m.match_key && m.party_name) {
          const name = String(m.party_name).trim();
          partyMappings.push({
            match_key: String(m.match_key).trim(),
            party_name: name,
          });
          if (name) storedPartiesSet.add(name);
        }
      });
    } else if (rawMappings && typeof rawMappings === "object") {
      Object.entries(rawMappings).forEach(([match_key, party_name]) => {
        if (match_key && party_name) {
          const name = String(party_name).trim();
          partyMappings.push({
            match_key: String(match_key).trim(),
            party_name: name,
          });
          if (name) storedPartiesSet.add(name);
        }
      });
    }

    // 3. Harvest any party_name from raw transactions
    if (Array.isArray(rawTransactions)) {
      rawTransactions.forEach((t) => {
        if (t && typeof t === "object") {
          const p = String(
            t["Assigned Business / Party Name"] ||
            t.party_name ||
            t["Party Name"] ||
            t.party ||
            ""
          ).trim();
          if (p && p.length > 2) storedPartiesSet.add(p);
        }
      });
    }

    const storedParties = Array.from(storedPartiesSet);
    const nowIso = new Date().toISOString();

    // Batch upsert all party names and party mappings in chunks (avoids sequential DB timeouts)
    const mappingRowsMap = new Map<string, { match_key: string; party_name: string; updated_at: string }>();

    for (const name of storedParties) {
      const cleanName = name.trim();
      const mk = sanitizePartyKey(cleanName);
      if (cleanName && mk && !mk.startsWith("__meta_")) {
        mappingRowsMap.set(mk, { match_key: mk, party_name: cleanName, updated_at: nowIso });
      }
    }

    for (const mapping of partyMappings) {
      const mk = mapping.match_key.trim();
      const pn = mapping.party_name.trim();
      if (mk && pn && !mk.startsWith("__meta_")) {
        mappingRowsMap.set(mk, { match_key: mk, party_name: pn, updated_at: nowIso });
      }
    }

    const allMappingRows = Array.from(mappingRowsMap.values());
    const MAPPING_BATCH_SIZE = 200;
    for (let i = 0; i < allMappingRows.length; i += MAPPING_BATCH_SIZE) {
      const batch = allMappingRows.slice(i, i + MAPPING_BATCH_SIZE);
      const { error: mapUpsertErr } = await (client as any)
        .from("party_mappings")
        .upsert(batch, { onConflict: "match_key" });
      if (mapUpsertErr) {
        console.warn("Batch party_mappings restore warning:", mapUpsertErr.message);
      }
    }

    // 3. Normalize and sanitize transactions
    const sanitizedTransactions: Transaction[] = [];
    for (const t of rawTransactions) {
      if (!t || typeof t !== "object") continue;

      const rawDate = t.date || t.Date || t.txn_date || t.transaction_date || "";
      const date = normalizeDate(rawDate);
      if (!date) continue; // Skip items without recognizable date

      const parsedAmt = parseAmount(t.amount !== undefined ? t.amount : (t.Amount || 0));
      const amount = parsedAmt.amount;

      let type: "Credit" | "Debit" = "Credit";
      if (t.type === "Debit" || t.type === "DR" || t.type === "dr") {
        type = "Debit";
      } else if (t.type === "Credit" || t.type === "CR" || t.type === "cr") {
        type = "Credit";
      } else if (parsedAmt.raw < 0) {
        type = "Debit";
      }

      const bank = String(t.bank || t.Bank || "Other Bank").trim();
      const description = String(
        t.description || t.Description || t.narration || t.particulars || ""
      ).trim();
      const rawUtr = String(
        t.utr || t.UTR || t["UTR / Reference"] || t.ref || t.reference || t.ref_no || ""
      ).trim();
      const utr = cleanUTR(description, rawUtr);
      const rawPartyName = String(
        t["Assigned Business / Party Name"] ||
        t.party_name ||
        t["Party Name"] ||
        t.party ||
        t.Party ||
        ""
      ).trim();
      const balance =
        t.balance !== undefined && t.balance !== null && !isNaN(Number(t.balance))
          ? Number(t.balance)
          : t.Balance !== undefined && t.Balance !== null && !isNaN(Number(t.Balance))
          ? Number(t.Balance)
          : null;
      const party_match_key =
        String(t["Party match key"] || t["Party Match Key"] || t.party_match_key || "").trim() ||
        extractPartyMatchKey(description);
      const party_name = rawPartyName || resolvePartyName(description, party_match_key);
      const source_file = String(
        t["Source file"] || t["Source File"] || t.source_file || "backup_import.json"
      ).trim();

      // S5 fix: Always recompute fingerprint server-side from raw fields; never trust client-provided ones.
      const fingerprint = await computeFingerprint(bank, date, amount, type, utr, description, balance);

      const is_self_transfer = Boolean(
        t.is_self_transfer ?? t["Is_Internal"] ?? t["Is Internal"] ?? false
      );
      const is_fd_investment = Boolean(
        t.is_fd_investment ?? t["Is_FD"] ?? t["Is FD"] ?? false
      );
      const is_duplicate_utr = Boolean(
        t.is_duplicate_utr ?? t["Duplicate UTR"] ?? false
      );

      sanitizedTransactions.push({
        fingerprint,
        bank,
        date,
        description,
        party_name,
        amount,
        type,
        utr,
        balance,
        party_match_key,
        source_file,
        is_self_transfer,
        is_fd_investment,
        is_duplicate_utr,
      });
    }

    // 4. Restore transactions with deduplication
    const result = await syncTransactionsWithDB(client, sanitizedTransactions);

    // 5. Restore investments & loans if present in backup
    let restoredInvestments = 0;
    if (Array.isArray(backup.investments) && backup.investments.length > 0) {
      await saveInvestmentsInDB(client, backup.investments);
      restoredInvestments = backup.investments.length;
    }

    let restoredLoans = 0;
    if (Array.isArray(backup.loans) && backup.loans.length > 0) {
      await saveLoansInDB(client, backup.loans);
      restoredLoans = backup.loans.length;
    }

    return NextResponse.json({
      success: true,
      restoredParties: storedParties.length,
      restoredMappings: partyMappings.length,
      restoredInvestments,
      restoredLoans,
      transactionsResult: result,
    });
  } catch (err: any) {
    console.error("API /backup/import error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to process backup file" },
      { status: 500 }
    );
  }
}
