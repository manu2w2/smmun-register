import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSubmission } from "../_shared/submission.ts";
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
  const [first, second] = validateSubmission(data).data.participants;
  assert.equal(first.specificNeeds, "");
  assert.equal(second.specificNeeds, "Apoyo");
  assert.equal(Object.hasOwn(second, "experience"), false);
  assert.equal(Object.hasOwn(second, "otherLevel"), false);
  for (const consent of [false, "true", undefined]) {
    assert.equal(validateSubmission({ ...data, consent }).error, "invalid_submission");
  }
  for (const specificNeeds of [null, "a".repeat(1001)]) {
    data.participants[1].specificNeeds = specificNeeds;
    assert.equal(validateSubmission(data).field, "specificNeeds");
  }
});

test("rechaza fechas inválidas y exige el nombre para otro nivel", () => {
  const data = sample();
  for (const birthDate of ["2016-02-30", "0000-01-01"]) {
    assert.equal(validateSubmission({ ...data, participants: [{ ...data.participants[0], birthDate }] }).error, "ineligible");
  }
  data.participants[0].level = "Otro equivalente";
  assert.equal(validateSubmission(data).field, "otherLevel");
  data.participants[0].otherLevel = "Equivalente a secundaria";
  assert.ok(validateSubmission(data).data);
});

test("rechaza códigos repetidos y comprobantes con encabezado inválido o truncado", () => {
  const data = sample();
  data.participants.push(data.participants[0]);
  data.codes = ["codigo_sintetico_1", "codigo_sintetico_1"];
  assert.equal(validateSubmission(data).error, "invalid_submission");
  assert.equal(receiptType(new TextEncoder().encode("archivo de prueba.pdf")), null);
  assert.equal(receiptType(new TextEncoder().encode("%PDF-1.5\nsin final")), null);
  assert.equal(receiptType(new TextEncoder().encode("%PDF-1.5\nprueba\n%%EOF\n")), "application/pdf");
});

test("el comprobante debe respetar el límite, la extensión y el formato detectado", async () => {
  const { readReceipt } = await import("../_shared/intake.ts");
  const content = "%PDF-1.5\nprueba\n%%EOF\n";
  const file = new File([content], "comprobante.PDF", { type: "application/octet-stream" });
  const policy = { maxReceiptBytes: file.size, receiptExtensions: ["pdf", "png"] };
  assert.equal((await readReceipt(file, policy)).type, "application/pdf");
  assert.equal(await readReceipt(file, { ...policy, maxReceiptBytes: file.size - 1 }), null);
  assert.equal(await readReceipt(file, { ...policy, receiptExtensions: ["jpeg"] }), null);
  assert.equal(await readReceipt(new File([content], "archivo.png"), policy), null);
  assert.equal(await readReceipt(new File([content], "archivo"), policy), null);
  const jpeg = new Uint8Array([255,216,255,0,0,0,0,0,0,0,0,0,0,0,255,217]);
  const jpegOnly = { ...policy, receiptExtensions: ["jpeg"] };
  assert.equal((await readReceipt(new File([jpeg], "archivo.jpeg"), jpegOnly)).type, "image/jpeg");
  assert.equal(await readReceipt(new File([jpeg], "archivo.jpg"), jpegOnly), null);
});

test("la huella de una solicitud no cambia al pasar la medianoche en Mérida", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-04-02T05:59:59Z") });
  const data = sample();
  data.participants.push({ ...data.participants[0], birthDate: "2027-04-02" });
  const body = new FormData();
  body.set("payload", JSON.stringify(data));
  body.set("receipt", new Blob(["%PDF-1.5\nPrueba\n%%EOF"]), "pago.pdf");
  const parse = () => parseSubmission(new Request("https://example.invalid/submit", { method: "POST", body }), false, false);
  const first = await parse();
  assert.deepEqual(first.failure, { error: "ineligible", field: "birthDate", index: 1 });
  t.mock.timers.tick(1000);
  const next = await parse();
  assert.ok(next.data);
  assert.equal(next.signature, first.signature);
});
