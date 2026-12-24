import assert from "node:assert/strict";
import { test } from "node:test";
import { fields, receiptType, validateSubmission } from "./validation.ts";

function sample() {
  const person = Object.fromEntries(Object.keys(fields).map(key => [key, "Ejemplo"]));
  Object.assign(person, {
    birthDate: "2015-05-24", email: "o'connor@example.invalid", phone: "9991234567",
    emergencyPhone: "9997654321", level: "Secundaria",
  });
  return {
    participants: [person], codes: [], preferences: [], edition: "test", startsOn: "2027-05-25",
    waitlisted: true, amount: null, rulesVersion: "v1", consentVersion: "v1",
    consent: true,
  };
}

test("normaliza solo los datos vigentes y exige el consentimiento general", () => {
  const data = sample();
  data.participants.push({ ...data.participants[0], experience: "Ninguno", specificNeeds: " Apoyo ", otherLevel: "NA" });
  const [first, second] = validateSubmission(data, "2027-04-01").data.participants;
  assert.equal(first.specificNeeds, "");
  assert.equal(second.specificNeeds, "Apoyo");
  assert.equal(Object.hasOwn(second, "experience"), false);
  assert.equal(Object.hasOwn(second, "otherLevel"), false);
  for (const consent of [false, "true", undefined]) {
    assert.equal(validateSubmission({ ...data, consent }, "2027-04-01").error, "invalid_submission");
  }
  for (const specificNeeds of [null, "a".repeat(1001)]) {
    data.participants[1].specificNeeds = specificNeeds;
    assert.equal(validateSubmission(data, "2027-04-01").field, "specificNeeds");
  }
});

test("rechaza fechas inválidas y exige el nombre para otro nivel", () => {
  const data = sample();
  for (const birthDate of ["2016-02-30", "2027-04-02"]) {
    assert.equal(validateSubmission({ ...data, participants: [{ ...data.participants[0], birthDate }] }, "2027-04-01").error, "ineligible");
  }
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

test("el comprobante debe respetar el límite, la extensión y el formato detectado", async () => {
  const { readReceipt } = await import("../_shared/intake.ts");
  const content = "%PDF-1.5\nprueba\n%%EOF\n";
  const file = new File([content], "comprobante.PDF", { type: "application/octet-stream" });
  const policy = { maxReceiptBytes: file.size, receiptExtensions: ["pdf", "png"] };
  assert.equal((await readReceipt(file, policy)).upload.type, "application/pdf");
  assert.equal(await readReceipt(file, { ...policy, maxReceiptBytes: file.size - 1 }), null);
  assert.equal(await readReceipt(file, { ...policy, receiptExtensions: ["jpeg"] }), null);
  assert.equal(await readReceipt(new File([content], "archivo.png"), policy), null);
  assert.equal(await readReceipt(new File([content], "archivo"), policy), null);
  const jpeg = new Uint8Array([255,216,255,0,0,0,0,0,0,0,0,0,0,0,255,217]);
  const jpegOnly = { ...policy, receiptExtensions: ["jpeg"] };
  assert.equal((await readReceipt(new File([jpeg], "archivo.jpeg"), jpegOnly)).upload.type, "image/jpeg");
  assert.equal(await readReceipt(new File([jpeg], "archivo.jpg"), jpegOnly), null);
});
