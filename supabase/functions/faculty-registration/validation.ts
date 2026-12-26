import { isRecord, isUuid } from "../_shared/validation.ts";

const text = (value: unknown, max = 254): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= max && !value.includes("\0");

export function validateFaculty(value: unknown, manual = false) {
  if (!isRecord(value) || (manual && value.kind !== "initial") || (value.kind !== "initial" && value.kind !== "expansion") ||
      !text(value.edition) || (value.paymentRevision !== undefined && !text(value.paymentRevision)) || value.consent !== true ||
      typeof value.unitAmount !== "number" || !Number.isSafeInteger(value.unitAmount) ||
      value.unitAmount < 1 || value.unitAmount > 2_147_483_647) return { error: "invalid_submission" };
  if (!Array.isArray(value.roster) || !value.roster.length) return { error: "invalid_roster" };
  const roster = [];
  for (const member of value.roster) {
    if (!isRecord(member) || !text(member.firstName) || !text(member.lastName)) return { error: "invalid_roster" };
    roster.push({ firstName: member.firstName.trim(), lastName: member.lastName.trim() });
  }
  const base = { edition: value.edition, unitAmount: value.unitAmount, consent: true,
    paymentRevision: value.paymentRevision, roster };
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
