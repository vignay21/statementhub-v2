import { SupabaseClient } from "@supabase/supabase-js";
import { Database } from "./types";
import { InvestmentItem } from "@/types/investment";

export const INVESTMENTS_META_KEY = "__meta_investments_v1";

/**
 * Fetches all saved investment & FD entries from Supabase `party_mappings` metadata.
 */
export async function fetchInvestmentsFromDB(
  client: SupabaseClient<Database> | SupabaseClient
): Promise<InvestmentItem[]> {
  const { data, error } = await (client as any)
    .from("party_mappings")
    .select("party_name")
    .eq("match_key", INVESTMENTS_META_KEY)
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
 * Persists the complete list of investment & FD entries to Supabase.
 */
export async function saveInvestmentsInDB(
  client: SupabaseClient<Database> | SupabaseClient,
  items: InvestmentItem[]
): Promise<boolean> {
  const { error } = await (client as any).from("party_mappings").upsert({
    match_key: INVESTMENTS_META_KEY,
    party_name: JSON.stringify(items),
    updated_at: new Date().toISOString(),
  });

  if (error) {
    console.error("Error saving investments in DB:", error);
    return false;
  }
  return true;
}
