import { Transaction } from "@/types/transaction";

const DAY_MS = 86_400_000;

function parseDDMMYYYYMs(dateStr: string): number | null {
  const parts = (dateStr || "").split("-");
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts.map(Number);
  if (!dd || !mm || !yyyy) return null;
  const ms = Date.UTC(yyyy, mm - 1, dd);
  return Number.isNaN(ms) ? null : ms;
}

function normalizeChequeNo(raw: string): string {
  return raw.replace(/^0+/, "");
}

function extractChequeNoFromRejection(descUpper: string): string | null {
  // e.g. "REJECT:266:FUNDS INSUFFICIENT"
  const rejectColon = descUpper.match(/\bREJECT\s*:\s*0*(\d{2,10})\b/);
  if (rejectColon) return normalizeChequeNo(rejectColon[1]);

  // e.g. "CHQ NO 000266 RETURN" or "CHEQUE 266 REJECTED"
  const chqNo = descUpper.match(/\b(?:CHQ|CHEQUE)\s*(?:NO\.?|NUMBER)?\s*[:#-]?\s*0*(\d{2,10})\b/);
  if (chqNo) return normalizeChequeNo(chqNo[1]);

  return null;
}

function isDirectRejectedChequeNarration(descUpper: string): boolean {
  if (!descUpper) return false;
  if (/\bREJECT\s*:\s*\d+/.test(descUpper)) return true;
  if (/\b(CHQ|CHEQUE)\s*(REJECT|REJ|RETURN|RET|BOUNCE|DISHONOUR|DISHONOR)\b/.test(descUpper)) {
    return true;
  }
  if (/\b(INWARD|OUTWARD)\s*(CHQ|CHEQUE)?\s*RETURN\b/.test(descUpper)) return true;
  if (
    /\b(FUNDS?\s+INSUFFICIENT|INSUFFICIENT\s+FUNDS?|REFER\s+TO\s+DRAWER|EXCEEDS?\s+ARRANGEMENT|PAYMENT\s+STOPPED\s+BY\s+DRAWER)\b/.test(
      descUpper
    )
  ) {
    return true;
  }
  return false;
}

function matchesChequeNumber(t: Transaction, normChequeNo: string): boolean {
  if (!normChequeNo) return false;
  const utrNorm = normalizeChequeNo((t.utr || "").trim());
  if (utrNorm && utrNorm === normChequeNo) return true;

  const descUpper = (t.description || "").toUpperCase();
  const tokenRegex = new RegExp(`(?:^|[^0-9])0*${normChequeNo}(?:$|[^0-9])`);
  return tokenRegex.test(descUpper);
}

/**
 * Identifies rejected/bounced cheque entries (e.g. "REJECT:266:FUNDS INSUFFICIENT")
 * as well as the paired original cheque/clearing transaction (e.g. "CLG/.../000266/...")
 * in the same bank with the same amount and opposite type within ±7 days.
 */
export function detectRejectedCheques(transactions: Transaction[]): boolean[] {
  const result: boolean[] = new Array(transactions.length).fill(false);

  for (let i = 0; i < transactions.length; i++) {
    const rej = transactions[i];
    const descUpper = (rej.description || "").toUpperCase();
    if (!isDirectRejectedChequeNarration(descUpper)) continue;

    result[i] = true;

    const chequeNo = extractChequeNoFromRejection(descUpper);
    const rejDateMs = parseDDMMYYYYMs(rej.date);
    const rejBank = (rej.bank || "").trim().toLowerCase();

    for (let j = 0; j < transactions.length; j++) {
      if (i === j || result[j]) continue;
      const cand = transactions[j];

      if ((cand.bank || "").trim().toLowerCase() !== rejBank) continue;
      if (cand.type === rej.type) continue;
      if (Math.abs(cand.amount - rej.amount) >= 0.01) continue;

      const candDateMs = parseDDMMYYYYMs(cand.date);
      if (rejDateMs !== null && candDateMs !== null) {
        const maxWindow = chequeNo ? 7 * DAY_MS : 3 * DAY_MS;
        if (Math.abs(candDateMs - rejDateMs) > maxWindow) continue;
      }

      if (chequeNo) {
        if (matchesChequeNumber(cand, chequeNo)) {
          result[j] = true;
        }
      } else if (/\b(CLG|CHQ|CHEQUE|CLEARING)\b/i.test(cand.description || "")) {
        result[j] = true;
      }
    }
  }

  return result;
}
