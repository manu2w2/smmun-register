export const maxReceipt = 10_000_000;
export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
export function receiptType(bytes: Uint8Array) {
  const ascii = (start: number, end: number) => new TextDecoder().decode(bytes.slice(start, end));
  if (bytes.length < 16 || bytes.length > maxReceipt) return null;
  if (ascii(0, 5) === "%PDF-" && new TextDecoder().decode(bytes.slice(-1024)).trimEnd().endsWith("%%EOF")) return "application/pdf";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes.at(-2) === 255 && bytes.at(-1) === 217) return "image/jpeg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte) &&
      ascii(12, 16) === "IHDR" && ascii(bytes.length - 8, bytes.length - 4) === "IEND") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" && ["VP8 ", "VP8L", "VP8X"].includes(ascii(12, 16)) &&
      new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) + 8 === bytes.length) return "image/webp";
  return null;
}
