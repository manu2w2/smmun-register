import { isRecord, isUuid } from "../_shared/validation.ts";

const text = (value: unknown, max = 254): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= max && !value.includes("\0");

export function validateFaculty(value: unknown, manual = false) {
  if (!isRecord(value) || (manual && value.kind !== "initial") || (value.kind !== "initial" && value.kind !== "expansion") ||
      !text(value.edition) || !text(value.privacyVersion) || value.privacy !== true ||
      typeof value.unitAmount !== "number" || !Number.isSafeInteger(value.unitAmount) ||
      value.unitAmount < 1 || value.unitAmount > 2_147_483_647) return { error: "invalid_submission" };
  if (!Array.isArray(value.roster) || value.roster.length < (!manual && value.kind === "initial" ? 4 : 1) ||
      !value.roster.every(name => text(name))) return { error: "invalid_roster" };
  const base = { edition: value.edition, unitAmount: value.unitAmount, privacy: true,
    privacyVersion: value.privacyVersion, roster: value.roster.map(name => name.trim()) };
  if (value.kind === "expansion") {
    if (!isUuid(value.folio)) return { error: "invalid_folio" };
    return { data: { ...base, kind: "expansion", folio: value.folio.toLowerCase() } };
  }
  if (!isRecord(value.contact)) return { error: "invalid_contact" };
  const contact: Record<string, string> = {};
  for (const field of ["firstName", "lastName", "email", "phone", "institution", "position"]) {
    const entry = value.contact[field];
    if (!text(entry)) return { error: "invalid_contact", field };
    contact[field] = entry.trim();
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) return { error: "invalid_contact", field: "email" };
  if (!/^[+\d().\s-]+$/.test(contact.phone) || !/^\d{7,15}$/.test(contact.phone.replace(/\D/g, ""))) {
    return { error: "invalid_contact", field: "phone" };
  }
  return { data: { ...base, kind: "initial", contact } };
}
