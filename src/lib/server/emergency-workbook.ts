import writeExcelFile from "write-excel-file/node";
import { emergencyCell, emergencyColumns, type EmergencyRow } from "../panel/emergency-report.ts";

export function emergencyWorkbook(rows: EmergencyRow[]) {
  const headers = emergencyColumns.map(([, label]) => ({ value: label, type: String, fontWeight: "bold" as const }));
  const cells = rows.map(row => emergencyColumns.map(([field]) => ({
    // Literal text preserves leading zeros, plus signs and formula-like input.
    value: emergencyCell(row, field), type: String, wrap: true,
  })));
  return writeExcelFile([headers, ...cells], {
    sheet: "Emergencias",
    columns: emergencyColumns.map(([, , width]) => ({ width })),
    stickyRowsCount: 1,
  }).toBuffer();
}
