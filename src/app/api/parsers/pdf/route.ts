import { NextRequest, NextResponse } from "next/server";
import { getGeminiClient } from "@/lib/ai/gemini-client";
import { fetchLiveGeminiModels } from "@/lib/ai/gemini-models";
import { normalizeDate } from "@/lib/formatters/date";
import { parseAmount } from "@/lib/parsers/amount-parser";
import { computeFingerprint } from "@/lib/business/fingerprint";
import { extractPartyMatchKey } from "@/lib/business/party-match-key";
import { resolvePartyName } from "@/lib/business/party-resolver";
import { extractIdentifier, isIFSCCode } from "@/lib/parsers/utr-extractor";
import { inferBank } from "@/lib/parsers/bank-detector";
import { Transaction } from "@/types/transaction";

export async function POST(req: NextRequest) {
  try {
    // S7 fix: Guard maximum request size before reading multipart body
    const contentLength = req.headers.get("content-length");
    const MAX_PDF_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
    if (contentLength && parseInt(contentLength, 10) > MAX_PDF_SIZE_BYTES) {
      return NextResponse.json({ error: "PDF file is too large (maximum 15 MB allowed)" }, { status: 413 });
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const customKey = (formData.get("apiKey") as string | null) || undefined;

    if (!file) {
      return NextResponse.json({ error: "No PDF file provided" }, { status: 400 });
    }

    if (file.size > MAX_PDF_SIZE_BYTES) {
      return NextResponse.json({ error: "PDF file is too large (maximum 15 MB allowed)" }, { status: 413 });
    }

    const genAI = getGeminiClient(customKey);
    if (!genAI) {
      return NextResponse.json(
        {
          error:
            "Gemini API key is not configured. Set GEMINI_API_KEY in environment variables or enter it in the AI Assistant.",
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const base64Data = Buffer.from(arrayBuffer).toString("base64");

    const prompt = `You are an expert banking statement extraction engine.
Extract all individual bank transactions from this PDF statement into a clean JSON object.
First, identify the SINGLE issuing bank of this entire PDF statement from the bank logo/header at the top of the document (e.g. "HDFC Bank", "Canara Bank", "ICICI Bank", "SBI", "Axis Bank", "Kotak Bank").
IMPORTANT: Do NOT use the counterparty/customer bank names found inside UPI or NEFT narrations (e.g. "Payment fr/State Bank", "UNION BANK", "YES BANK") as the statement bank. Every transaction in a single PDF belongs to the SAME issuing bank.

Return ONLY a valid JSON object with:
- "statementBank": The single issuing bank name for the whole statement (e.g. "ICICI Bank", "HDFC Bank", "Canara Bank", "SBI", "Axis Bank", "Kotak Bank").
- "transactions": Array of objects, each with:
  - "date": Transaction date in DD-MM-YYYY format.
  - "description": Full transaction narration or description.
  - "debit": Withdrawal/debit amount as a number (or 0/null if credit).
  - "credit": Deposit/credit amount as a number (or 0/null if debit).
  - "reference": Cheque number, UTR, UPI transaction ID, or IMPS reference if available, else empty string.
  - "balance": Account balance after transaction as a number, or null if not available.`;

    // Query live available models on this key and try in order of priority
    const modelsToTry = await fetchLiveGeminiModels(customKey);

    let responseText = "";
    let lastError: any = null;

    for (const modelName of modelsToTry) {
      try {
        console.log(`[PDF Parser] Attempting extraction with model: ${modelName}...`);
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.0,
          },
        });

        const result = await model.generateContent([
          {
            inlineData: {
              data: base64Data,
              mimeType: "application/pdf",
            },
          },
          prompt,
        ]);

        responseText = result.response.text();
        if (responseText) {
          console.log(`[PDF Parser] Successfully extracted transactions using: ${modelName}`);
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`[PDF Parser] Model ${modelName} busy or unavailable (${err.message}). Trying next model...`);
      }
    }

    if (!responseText) {
      throw new Error(lastError?.message || "All Gemini models failed to parse the PDF statement.");
    }

    let parsedList: any[] = [];
    let aiStatementBank = "";
    try {
      const parsedJson = JSON.parse(responseText);
      if (Array.isArray(parsedJson)) {
        parsedList = parsedJson;
      } else if (parsedJson && typeof parsedJson === "object") {
        aiStatementBank = String(parsedJson.statementBank || parsedJson.bank || "").trim();
        parsedList = parsedJson.transactions || parsedJson.data || [];
      }
    } catch {
      throw new Error("Failed to parse Gemini AI response into valid transaction list.");
    }

    // Determine one single authoritative bank for the entire PDF statement
    const sampleDescs = parsedList
      .slice(0, 40)
      .map((item: any) => String(item?.description || item?.Description || item?.narration || ""));
    const inferred = inferBank(file.name, aiStatementBank ? [aiStatementBank] : [], sampleDescs);
    const statementBank =
      inferred !== "Unknown Bank"
        ? inferred
        : aiStatementBank || "Other Bank";

    const transactions: Transaction[] = [];

    for (const item of parsedList) {
      if (!item || typeof item !== "object") continue;

      const date = normalizeDate(item.date || item.Date || "");
      if (!date) continue;

      const desc = String(item.description || item.Description || item.narration || "").trim();
      const ref = String(item.reference || item.Reference || item.utr || item.ref || "").trim();
      const bank = statementBank;

      const debitAmt = parseAmount(item.debit || 0).amount;
      const creditAmt = parseAmount(item.credit || 0).amount;

      let amount = creditAmt;
      let type: "Credit" | "Debit" = "Credit";

      if (debitAmt > 0) {
        amount = debitAmt;
        type = "Debit";
      } else if (creditAmt > 0) {
        amount = creditAmt;
        type = "Credit";
      }

      const balance =
        item.balance !== undefined && item.balance !== null && !isNaN(Number(item.balance))
          ? Number(item.balance)
          : null;

      const party_match_key = extractPartyMatchKey(desc);
      const party_name = resolvePartyName(desc, party_match_key);
      let utr = extractIdentifier(desc, ref);
      if (isIFSCCode(utr)) {
        utr = "";
      }
      const fingerprint = await computeFingerprint(bank, date, amount, type, utr, desc, balance);

      transactions.push({
        fingerprint,
        bank,
        date,
        description: desc,
        party_name,
        amount,
        type,
        utr,
        balance,
        party_match_key,
        source_file: file.name,
      });
    }

    return NextResponse.json({
      success: true,
      filename: file.name,
      transactions,
    });
  } catch (err: any) {
    console.error("PDF Parse API error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to extract transactions from PDF" },
      { status: 500 }
    );
  }
}
