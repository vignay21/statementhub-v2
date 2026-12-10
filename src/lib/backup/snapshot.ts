import { SupabaseClient } from "@supabase/supabase-js";
import { Database } from "@/lib/supabase/types";
import { fetchTransactionsFromDB } from "@/lib/supabase/transactions";
import { fetchPartyNamesFromDB, fetchPartyMappingsFromDB } from "@/lib/supabase/party-mappings";
import { fetchInvestmentsFromDB } from "@/lib/supabase/investments";
import { fetchLoansFromDB } from "@/lib/supabase/loans";

export const BACKUPS_BUCKET = "backups";
export const DEFAULT_RETENTION_DAYS = 14;

/**
 * Formats a Date into `statementhub_backup_DD-MM-YYYY.json` (UTC).
 */
export function formatBackupFilename(date: Date = new Date()): string {
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = String(date.getUTCFullYear());
  return `statementhub_backup_${day}-${month}-${year}.json`;
}

/**
 * Extracts a UTC epoch timestamp from a backup filename supporting both
 * `DD-MM-YYYY` and legacy `YYYY-MM-DD` date stamps. Returns 0 if unparseable.
 */
export function extractBackupTimestamp(filename: string): number {
  const ddmmyyyy = filename.match(/(\d{2})-(\d{2})-(\d{4})/);
  if (ddmmyyyy) {
    const [, dd, mm, yyyy] = ddmmyyyy;
    const ms = Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd));
    if (!Number.isNaN(ms)) return ms;
  }

  const yyyymmdd = filename.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (yyyymmdd) {
    const [, yyyy, mm, dd] = yyyymmdd;
    const ms = Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd));
    if (!Number.isNaN(ms)) return ms;
  }

  return 0;
}

/**
 * Sorts backup file entries newest-first by parsed filename date, falling back
 * to storage timestamps and filename order.
 */
export function sortBackupFilesNewestFirst<
  T extends { name: string; updated_at?: string | null; created_at?: string | null }
>(files: T[]): T[] {
  return [...files].sort((a, b) => {
    const dateDiff = extractBackupTimestamp(b.name) - extractBackupTimestamp(a.name);
    if (dateDiff !== 0) return dateDiff;

    const aTime = Date.parse(a.updated_at || a.created_at || "") || 0;
    const bTime = Date.parse(b.updated_at || b.created_at || "") || 0;
    if (bTime !== aTime) return bTime - aTime;

    return b.name.localeCompare(a.name);
  });
}

/**
 * Builds a complete, backwards-compatible JSON backup snapshot of transactions,
 * stored party names, and party mappings.
 */
export async function buildFullBackupSnapshot(
  client: SupabaseClient<Database> | SupabaseClient
) {
  const [transactions, partyNames, partyMappings, investments, loans] = await Promise.all([
    fetchTransactionsFromDB(client),
    fetchPartyNamesFromDB(client),
    fetchPartyMappingsFromDB(client),
    fetchInvestmentsFromDB(client),
    fetchLoansFromDB(client),
  ]);

  const formattedTransactions = transactions.map((t) => ({
    ...t,
    "Assigned Business / Party Name": t.party_name,
    "Party match key": t.party_match_key,
    "Source file": t.source_file,
    "Transaction key": t.fingerprint,
    "Balance": t.balance,
    "Duplicate UTR": Boolean(t.is_duplicate_utr),
    "Is_Internal": Boolean(t.is_self_transfer),
    "Is_FD": Boolean(t.is_fd_investment),
  }));

  return {
    version: "2.0.0",
    exported_at: new Date().toISOString(),
    counts: {
      transactions: transactions.length,
      stored_parties: partyNames.length,
      party_mappings: partyMappings.length,
      investments: investments.length,
      loans: loans.length,
    },
    total_stored_party_names: partyNames.length,
    stored_party_names: partyNames,
    party_mappings: partyMappings,
    investments,
    loans,
    transactions: formattedTransactions,
  };
}

/**
 * Ensures the private Supabase Storage bucket for cloud backups exists.
 */
export async function ensureBackupsBucket(
  client: SupabaseClient<Database> | SupabaseClient
): Promise<void> {
  const { data: buckets, error: listError } = await client.storage.listBuckets();
  if (listError) {
    throw new Error(`Failed to list storage buckets: ${listError.message}`);
  }

  const exists = buckets?.some((b) => b.name === BACKUPS_BUCKET);
  if (!exists) {
    const { error: createError } = await client.storage.createBucket(BACKUPS_BUCKET, {
      public: false,
      allowedMimeTypes: ["application/json"],
    });
    if (createError && !createError.message.toLowerCase().includes("already exists")) {
      throw new Error(`Failed to create backups bucket: ${createError.message}`);
    }
  }
}

/**
 * Uploads today's full JSON snapshot to Supabase Storage and prunes backups
 * beyond the configured retention count (default: 14 daily backups).
 */
export async function runCloudBackup(
  client: SupabaseClient<Database> | SupabaseClient,
  retentionDays: number = DEFAULT_RETENTION_DAYS
) {
  await ensureBackupsBucket(client);

  const snapshot = await buildFullBackupSnapshot(client);
  const jsonText = JSON.stringify(snapshot, null, 2);
  const filename = formatBackupFilename();

  const { error: uploadError } = await client.storage
    .from(BACKUPS_BUCKET)
    .upload(filename, Buffer.from(jsonText, "utf-8"), {
      contentType: "application/json",
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Failed to upload cloud backup: ${uploadError.message}`);
  }

  // Prune old backups beyond retentionDays
  let prunedCount = 0;
  const { data: files } = await client.storage.from(BACKUPS_BUCKET).list("", {
    limit: 100,
    sortBy: { column: "name", order: "desc" },
  });

  if (files && files.length > retentionDays) {
    const jsonFiles = sortBackupFilesNewestFirst(
      files.filter((f) => f.name.endsWith(".json"))
    );

    const toDelete = jsonFiles.slice(retentionDays).map((f) => f.name);
    if (toDelete.length > 0) {
      const { error: removeError } = await client.storage
        .from(BACKUPS_BUCKET)
        .remove(toDelete);
      if (!removeError) {
        prunedCount = toDelete.length;
      }
    }
  }

  return {
    filename,
    sizeBytes: Buffer.byteLength(jsonText, "utf-8"),
    counts: snapshot.counts,
    prunedCount,
    retainedLimit: retentionDays,
  };
}
