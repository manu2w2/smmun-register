import assert from "node:assert/strict";
import { test } from "node:test";
import { fields, receiptType, validateSubmission } from "./validation.ts";

function sample() {
  const person = Object.fromEntries(Object.keys(fields).map(key => [key, "Ejemplo"]));
  Object.assign(person, {
    birthDate: "2015-05-24", email: "ana@example.invalid", phone: "9991234567",
    emergencyPhone: "9997654321", level: "Secundaria",
  });
  return {
    participants: [person], codes: [], preferences: [], responsible: 0, startsOn: "2027-05-25",
    waitlisted: true, amount: null, rulesVersion: "v1", privacyVersion: "v1", consentVersion: "v1",
    rules: true, privacy: true, accuracy: true, medicalConsent: true, guardian: true,
  };
}

test("admite solicitudes sin experiencia y conserva el orden de la huella anterior", () => {
  const data = sample();
  data.participants.push({ ...data.participants[0], experience: " Ninguno " });
  const [current, legacy] = validateSubmission(data, "2027-04-01").data.participants;
  assert.equal(Object.hasOwn(current, "experience"), false);
  assert.equal(legacy.experience, "Ninguno");
  const keys = Object.keys(legacy);
  assert.deepEqual(keys.slice(keys.indexOf("level"), keys.indexOf("level") + 3),
    ["level", "experience", "emergencyName"]);
});

test("admite el cumpleaños anterior al inicio y rechaza el del día de inicio", () => {
  const data = sample();
  assert.ok(validateSubmission(data, "2027-04-01").data);
  data.participants[0].birthDate = "2015-05-25";
  assert.equal(validateSubmission(data, "2027-04-01").error, "ineligible");
});

test("exige autorización de menores y el nombre para otro nivel", () => {
  const data = sample();
  data.guardian = false;
  assert.equal(validateSubmission(data, "2027-04-01").error, "guardian_required");
  data.guardian = true;
  data.participants[0].level = "Otro equivalente";
  assert.equal(validateSubmission(data, "2027-04-01").field, "otherLevel");
  data.participants[0].otherLevel = "Equivalente a secundaria";
  assert.ok(validateSubmission(data, "2027-04-01").data);
});

test("rechaza códigos repetidos y comprobantes con encabezado inválido o truncado", () => {
  const data = sample();
  data.participants.push(data.participants[0]);
  data.codes = ["codigo_sintetico_1", "codigo_sintetico_1"];
  assert.equal(validateSubmission(data, "2027-04-01").error, "invalid_submission");
  assert.equal(receiptType(new TextEncoder().encode("archivo de prueba.pdf")), null);
  assert.equal(receiptType(new TextEncoder().encode("%PDF-1.5\nsin final")), null);
  assert.equal(receiptType(new TextEncoder().encode("%PDF-1.5\nprueba\n%%EOF\n")), "application/pdf");
});
