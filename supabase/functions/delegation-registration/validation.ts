import { isRecord, isUuid } from "../_shared/validation.ts";
export { isRecord, isUuid, maxReceipt, receiptType } from "../_shared/validation.ts";
export const fields = {
  firstName: "Nombres", lastName: "Apellidos", birthDate: "Fecha de nacimiento",
  email: "Correo electrónico", phone: "Teléfono", school: "Institución educativa",
  level: "Nivel educativo",
  emergencyName: "Nombre del contacto de emergencia", emergencyRelation: "Parentesco o relación",
  emergencyPhone: "Teléfono de emergencia", accessibility: "Necesidades de accesibilidad",
  allergies: "Alergias y restricciones alimentarias", medical: "Información médica relevante",
} as const;
export const levels = ["Secundaria", "Preparatoria/bachillerato", "Técnico superior universitario",
  "Universidad/licenciatura", "Maestría", "Doctorado", "Otro equivalente"];
const legacyExperiences = ["Ninguno", "1–2", "3–5", "6–10", "Más de 10"];
export const validCode = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(value);
const validText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 1000 && !value.includes("\0");

function calendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = new Date(value + "T00:00:00Z");
  return !isNaN(time.getTime()) && time.toISOString().slice(0, 10) === value;
}

export function validateSubmission(value: unknown, today: string) {
  if (!isRecord(value)) return { error: "invalid_submission" };
  const { participants, codes, preferences, responsible, startsOn, waitlisted, amount,
    rulesVersion, privacyVersion, consentVersion } = value;
  if (!Array.isArray(participants) || ![1, 2].includes(participants.length) ||
      !Array.isArray(codes) || (codes.length !== 0 && codes.length !== participants.length) ||
      !codes.every(validCode) || new Set(codes).size !== codes.length ||
      (responsible !== 0 && !(responsible === 1 && participants.length === 2)) ||
      typeof startsOn !== "string" || !calendarDate(startsOn) || typeof waitlisted !== "boolean" ||
      (amount !== null && (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0)) ||
      !validText(rulesVersion) || !validText(privacyVersion) || !validText(consentVersion) ||
      value.rules !== true || value.privacy !== true || value.accuracy !== true ||
      value.medicalConsent !== true || typeof value.guardian !== "boolean" ||
      !Array.isArray(preferences) || preferences.length > 3) return { error: "invalid_submission" };

  const normalized = [];
  for (const [index, participant] of participants.entries()) {
    if (!isRecord(participant)) return { error: "invalid_submission" };
    const person: Record<string, string> = {};
    for (const field of Object.keys(fields)) {
      const entry = participant[field];
      if (!validText(entry)) return { error: "invalid_field", field, index };
      person[field] = entry.trim();
      // Conserva el orden de la huella para reintentos del formulario anterior.
      if (field === "level" && typeof participant.experience === "string" &&
          legacyExperiences.includes(participant.experience.trim())) {
        person.experience = participant.experience.trim();
      }
    }
    if (!calendarDate(person.birthDate) || person.birthDate > today ||
        person.birthDate >= String(Number(startsOn.slice(0, 4)) - 12).padStart(4, "0") + startsOn.slice(4)) {
      return { error: "ineligible", field: "birthDate", index };
    }
    if (person.birthDate > String(Number(today.slice(0, 4)) - 18).padStart(4, "0") + today.slice(4) &&
        value.guardian !== true) return { error: "guardian_required" };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)) return { error: "invalid_field", field: "email", index };
    for (const field of ["phone", "emergencyPhone"]) {
      if (!/^[+\d().\s-]+$/.test(person[field]) || !/^\d{7,15}$/.test(person[field].replace(/\D/g, ""))) {
        return { error: "invalid_field", field, index };
      }
    }
    if (!levels.includes(person.level)) return { error: "invalid_field", field: "level", index };
    if (person.level === "Otro equivalente") {
      if (!validText(participant.otherLevel)) return { error: "invalid_field", field: "otherLevel", index };
      person.otherLevel = participant.otherLevel.trim();
    }
    normalized.push(person);
  }
  const committees = new Set();
  const choices = [];
  for (const choice of preferences) {
    if (!isRecord(choice) || !validText(choice.committee) || committees.has(choice.committee) ||
        !Array.isArray(choice.ids) || !choice.ids.length || choice.ids.length > 3 ||
        !choice.ids.every(isUuid) || new Set(choice.ids).size !== choice.ids.length) {
      return { error: "preferences_changed" };
    }
    committees.add(choice.committee);
    choices.push({ committee: choice.committee, ids: choice.ids });
  }
  return { codes: codes as string[], data: {
    participants: normalized, preferences: choices, responsible, startsOn, waitlisted, amount,
    rulesVersion, privacyVersion, consentVersion,
    rules: true, privacy: true, accuracy: true, medicalConsent: true, guardian: value.guardian,
  } };
}
