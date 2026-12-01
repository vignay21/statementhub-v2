import Papa from "papaparse";
import { inferBank } from "./bank-detector";
import { findHeaderRow } from "./header-finder";
import { mapColumns } from "./column-mapper";
import { normalizeStatementRows } from "./normalizer";
import { ImportedStatement } from "@/types/statement";

export async function parseCSVStatement(file: File): Promise<ImportedStatement> {
  const text = await file.text();

  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(text, {
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          // Strip Excel formula-quoting wrappers like ="01-12-2026 13:35:28" or ="490.00"
          const rawRows = (results.data || []).map((row) =>
            row.map((cell) => {
              const s = String(cell ?? "").trim();
              const match = s.match(/^="([\s\S]*)"$/);
              return match ? match[1].trim() : s;
            })
          );
          if (!rawRows || rawRows.length === 0) {
            throw new Error(`File ${file.name} is empty.`);
          }

          const { headerIndex, headerRow, skippedRows } = findHeaderRow(rawRows);
          if (headerIndex === -1) {
            throw new Error(`Could not identify transaction table header in ${file.name}.`);
          }

          const columnMap = mapColumns(headerRow);

          // Collect sample narrations from the first 35 transactions to identify bank signatures
          const sampleDescriptions =
            columnMap.descCol >= 0
              ? rawRows
                  .slice(headerIndex + 1, headerIndex + 35)
                  .map((r) => String(r[columnMap.descCol] || ""))
                  .filter(Boolean)
              : [];

          const topLines = rawRows.slice(0, headerIndex + 1).map((r) => r.join(" "));
          const bank = inferBank(file.name, topLines, sampleDescriptions);

          const transactions = await normalizeStatementRows(
            rawRows,
            columnMap,
            bank,
            file.name,
            headerIndex + 1
          );

          resolve({
            filename: file.name,
            bank,
            transactions,
            original_columns: headerRow,
            skipped_rows: skippedRows,
          });
        } catch (err) {
          reject(err);
        }
      },
      error: (err: any) => reject(err),
    });
  });
}
