import { Transaction } from "@/types/transaction";

/**
 * Identifies Home Loan EMI debit transactions (e.g. Kotak Home Loan EMI via HDFC,
 * Canara Bank Hanamkonda Home Loan CASA drawdown, or any transaction assigned
 * to a Home Loan EMI party).
 */
export function detectHomeLoanEmis(transactions: Transaction[]): boolean[] {
  return transactions.map((t) => {
    if (t.type !== "Debit") return false;

    const partyUpper = (t.party_name || "").trim().toUpperCase();
    const descUpper = (t.description || "").trim().toUpperCase();

    if (
      partyUpper.includes("HOME LOAN EMI") ||
      partyUpper.includes("HNK HOME LOAN") ||
      partyUpper === "HOUSE EMI"
    ) {
      return true;
    }

    if (
      descUpper.includes("HOMELOANEMI") ||
      descUpper.includes("HOME LOAN EMI") ||
      descUpper.includes("HOUSE EMI") ||
      (descUpper.includes("160003276880") && descUpper.includes("DRAWDOWN"))
    ) {
      return true;
    }

    return false;
  });
}
