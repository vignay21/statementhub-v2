import { SupabaseClient } from "@supabase/supabase-js";
import { Database } from "@/lib/supabase/types";
import { fetchTransactionsFromDB } from "@/lib/supabase/transactions";
import { fetchPartyNamesFromDB, fetchPartyMappingsFromDB } from "@/lib/supabase/party-mappings";

export const BACKUPS_BUCKET = "backups";
export const DEFAULT_RETENTION_DAYS = 14;

/**
 * Builds a complete, backwards-compatible JSON backup snapshot of transactions,
 * stored party names, and party mappings.
 */
export async function buildFullBackupSnapshot(
  client: SupabaseClient<Database> | SupabaseClient
) {
  const [transactions, partyNames, partyMappings] = await Promise.all([
    fetchTransactionsFromDB(client),
    fetchPartyNamesFromDB(client),
    fetchPartyMappingsFromDB(client),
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
    },
    total_stored_party_names: partyNames.length,
    stored_party_names: partyNames,
    party_mappings: partyMappings,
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
  const dateStamp = new Date().toISOString().split("T")[0];
  const filename = `statementhub_backup_${dateStamp}.json`;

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
    const jsonFiles = files
      .filter((f) => f.name.endsWith(".json"))
      .sort((a, b) => b.name.localeCompare(a.name));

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
