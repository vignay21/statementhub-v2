import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/client";
import {
  updateTransactionPartyName,
  bulkUpdateTransactionPartyByMatchKey,
} from "@/lib/supabase/transactions";
import {
  savePartyNameInDB,
  savePartyMappingInDB,
  fetchPartyNamesFromDB,
  fetchPartyMappingsFromDB,
  fetchHiddenPartiesFromDB,
  deletePartyNameFromDB,
  renamePartyInDB,
  resetPartyNamesInDB,
} from "@/lib/supabase/party-mappings";
import { DEFAULT_STORED_PARTY_NAMES } from "@/lib/constants/default-parties";

// Q8 fix: Named constant instead of magic number
const MAX_ALLOWED_PARTY_DIRECTORY_SIZE = 200;

export async function GET() {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ parties: DEFAULT_STORED_PARTY_NAMES });
    }

    const [parties, rawMappings, hiddenParties] = await Promise.all([
      fetchPartyNamesFromDB(client),
      fetchPartyMappingsFromDB(client),
      fetchHiddenPartiesFromDB(client),
    ]);

    const mappings: Record<string, string> = {};
    for (const m of rawMappings) {
      if (m.match_key && m.party_name) {
        mappings[m.match_key.toUpperCase()] = m.party_name;
      }
    }

    // If corrupted with excess items, automatically prune back to baseline directory
    if (parties.length > MAX_ALLOWED_PARTY_DIRECTORY_SIZE) {
      console.log(`Pruning polluted party directory (${parties.length} items) back to baseline list (${DEFAULT_STORED_PARTY_NAMES.length} items)...`);
      await resetPartyNamesInDB(client, DEFAULT_STORED_PARTY_NAMES);
      return NextResponse.json({ parties: DEFAULT_STORED_PARTY_NAMES, mappings });
    }

    // Merge baseline 158 (excluding hidden/deleted ones) with any valid party names
    const visibleDefaults = DEFAULT_STORED_PARTY_NAMES.filter(
      (p) => !hiddenParties.has(p.trim().toUpperCase())
    );
    const merged = Array.from(new Set([...visibleDefaults, ...parties])).sort((a, b) =>
      a.localeCompare(b)
    );

    return NextResponse.json({ parties: merged, mappings });
  } catch (err: any) {
    console.error("API /transactions/party GET error:", err);
    return NextResponse.json({ parties: DEFAULT_STORED_PARTY_NAMES, mappings: {} });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
    }

    const partyNameParam = req.nextUrl.searchParams.get("name")?.trim();
    let partyNameBody = "";
    if (!partyNameParam) {
      try {
        const body = await req.json();
        if (typeof body?.party_name === "string") {
          partyNameBody = body.party_name.trim();
        }
      } catch {
        // No JSON body provided -> full directory reset
      }
    }

    const targetParty = partyNameParam || partyNameBody;
    if (targetParty) {
      const isDefault = DEFAULT_STORED_PARTY_NAMES.some(
        (p) => p.trim().toUpperCase() === targetParty.toUpperCase()
      );
      const ok = await deletePartyNameFromDB(client, targetParty, isDefault);
      return NextResponse.json({ success: ok, deleted: targetParty });
    }

    await resetPartyNamesInDB(client, DEFAULT_STORED_PARTY_NAMES);
    return NextResponse.json({
      success: true,
      message: "Reset directory to authorized 158 party names",
      count: DEFAULT_STORED_PARTY_NAMES.length,
      parties: DEFAULT_STORED_PARTY_NAMES,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured." }, { status: 500 });
    }

    const body = await req.json();
    const { party_name } = body;

    const cleanParty = typeof party_name === "string" ? party_name.trim().toUpperCase() : "";
    if (!cleanParty) {
      return NextResponse.json({ error: "party_name is required." }, { status: 400 });
    }

    const ok = await savePartyNameInDB(client, cleanParty);
    return NextResponse.json({ success: ok, party_name: cleanParty });
  } catch (err: any) {
    console.error("API /transactions/party POST error:", err);
    return NextResponse.json({ error: err.message || "Failed to save party" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured." }, { status: 500 });
    }

    const body = await req.json();
    const { fingerprint, match_key, party_name, save_mapping } = body;
    const shouldSaveMapping = save_mapping !== false;

    if (typeof party_name !== "string") {
      return NextResponse.json({ error: "party_name must be a string." }, { status: 400 });
    }

    const cleanParty = party_name.trim().toUpperCase();

    if (!cleanParty && !fingerprint && !match_key) {
      return NextResponse.json(
        { error: "fingerprint or match_key is required when clearing party_name." },
        { status: 400 }
      );
    }

    // Parallelize writes to Supabase for minimum latency
    const tasks: Promise<any>[] = [];

    if (cleanParty) {
      if (match_key && shouldSaveMapping) {
        tasks.push(savePartyMappingInDB(client, match_key, cleanParty));
      } else {
        tasks.push(savePartyNameInDB(client, cleanParty));
      }
    }

    if (fingerprint) {
      tasks.push(updateTransactionPartyName(client, fingerprint, cleanParty));
    } else if (match_key) {
      tasks.push(bulkUpdateTransactionPartyByMatchKey(client, match_key, cleanParty));
    }

    const results = await Promise.all(tasks);

    return NextResponse.json({
      success: true,
      party_name: cleanParty,
      updatedCount: typeof results[1] === "number" ? results[1] : 1,
    });
  } catch (err: any) {
    console.error("API /transactions/party error:", err);
    return NextResponse.json({ error: err.message || "Failed to update party" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const client = getSupabaseServerClient();
    if (!client) {
      return NextResponse.json({ error: "Supabase not configured." }, { status: 500 });
    }

    const body = await req.json();
    const oldName = typeof body?.old_name === "string" ? body.old_name.trim() : "";
    const newName = typeof body?.new_name === "string" ? body.new_name.trim().toUpperCase() : "";

    if (!oldName || !newName) {
      return NextResponse.json(
        { error: "Both old_name and new_name are required." },
        { status: 400 }
      );
    }

    const result = await renamePartyInDB(client, oldName, newName);

    return NextResponse.json({
      success: true,
      old_name: oldName,
      new_name: newName,
      updatedTransactionsCount: result.updatedTransactionsCount,
      updatedMappingsCount: result.updatedMappingsCount,
    });
  } catch (err: any) {
    console.error("API /transactions/party PUT error:", err);
    return NextResponse.json({ error: err.message || "Failed to rename party" }, { status: 500 });
  }
}
