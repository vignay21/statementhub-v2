import { extractPartyMatchKey, sanitizePartyKey } from "./party-match-key";

/**
 * Automatically resolves a party name for a transaction based on:
 * 1. Explicit party name (if already provided)
 * 2. Stored party mappings (by match_key, description, or sanitized key)
 * 3. Cash deposit narrations (e.g. "BY CASH -PARKAL SIKINDER" -> "CASH DEPOSIT")
 */
export function resolvePartyName(
  description: string,
  partyMatchKey?: string,
  partyMappings?: Record<string, string> | Map<string, string>
): string {
  const desc = (description || "").trim();
  const matchKey = (partyMatchKey || extractPartyMatchKey(desc)).trim().toUpperCase();
  const sanitizedDesc = sanitizePartyKey(desc);

  // 1. Lookup in partyMappings (ignoring dangerous generic prefixes)
  const GENERIC_KEYS = new Set([
    "NEFT CR",
    "NEFT DR",
    "RTGS CR",
    "RTGS DR",
    "MMT",
    "IMPS",
    "UPI",
    "TRANSFER",
    "PAYMENT",
  ]);
  if (partyMappings) {
    const getMapping = (key: string): string | undefined => {
      if (!key) return undefined;
      const upper = key.trim().toUpperCase();
      if (GENERIC_KEYS.has(upper)) return undefined;
      if (partyMappings instanceof Map) {
        return partyMappings.get(upper) || partyMappings.get(key.trim());
      }
      return partyMappings[upper] || partyMappings[key.trim()];
    };

    const mapped =
      getMapping(matchKey) ||
      getMapping(desc) ||
      getMapping(sanitizedDesc);
    if (mapped) return mapped;
  }

  // 2. Explicit rule for PARKAL SIKINDER or general cash deposits
  if (/PARKAL\s+SIKINDER/i.test(desc) || /PARKAL\s+SIKINDER/i.test(matchKey)) {
    return "CASH DEPOSIT";
  }

  if (
    /^(?:BY\s+CASH|CASH\s+DEP(?:OSIT)?|CSH\s+DEP)\b/i.test(desc) ||
    /^(?:BY\s+CASH|CASH\s+DEP(?:OSIT)?|CSH\s+DEP)\b/i.test(matchKey)
  ) {
    return "CASH DEPOSIT";
  }

  // 3. Canara Bank Hanamkonda Home Loan EMI
  if (/160003276880/i.test(desc) || /Drawdown From CASA/i.test(desc)) {
    return "HNK HOME LOAN EMI";
  }

  // 4. ICICI -> Canara internal self-transfers (MMT/IMPS or INF/NEFT to LAKSHMIDEVIAGEN / CNRB0006850)
  if (
    /(?:MMT\/IMPS|INF\/NEFT)/i.test(desc) &&
    /(?:LAKSHMI\s*DEVI|LAKSHMIDEV|SELFTRANSFER)/i.test(desc) &&
    /CNRB0006850/i.test(desc)
  ) {
    return "SELF TRANSFER";
  }

  // 5. Sri Nithya Pharma / Sri Nithya Hyd (NEFT, IMPS, and UPI account 0505034713)
  if (/SRI\s*NITHYA|SRINITHY|0505034713/i.test(desc)) {
    return "SRI NITHYA HYD";
  }

  // 6. Dr. Reddy's Laboratories (matches DrreddysInvoice / DrReddysInvoice regardless of casing)
  if (/DrreddysInvoice/i.test(desc)) {
    return "DR REDDYS";
  }

  return "";
}

