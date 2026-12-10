import { SupabaseClient } from "@supabase/supabase-js";
import { Database } from "./types";
import { LoanItem } from "@/types/loan";

export const LOANS_META_KEY = "__meta_loans_v1";

/**
 * Fetches all saved loan & EMI entries from Supabase `party_mappings` metadata.
 */
export async function fetchLoansFromDB(
  client: SupabaseClient<Database> | SupabaseClient
): Promise<LoanItem[]> {
  const { data, error } = await (client as any)
    .from("party_mappings")
    .select("party_name")
    .eq("match_key", LOANS_META_KEY)
    .maybeSingle();

  if (error || !data?.party_name) return [];

  try {
    const parsed = JSON.parse(data.party_name);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Persists the complete list of loan & EMI entries to Supabase.
 */
export async function saveLoansInDB(
  client: SupabaseClient<Database> | SupabaseClient,
  items: LoanItem[]
): Promise<boolean> {
  const { error } = await (client as any).from("party_mappings").upsert({
    match_key: LOANS_META_KEY,
    party_name: JSON.stringify(items),
    updated_at: new Date().toISOString(),
  });

  if (error) {
    console.error("Error saving loans in DB:", error);
    return false;
  }
  return true;
}
