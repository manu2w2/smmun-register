import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fields } from "../supabase/functions/delegation-registration/validation.ts";

const url = "https://thospiqlsgtsxzkbpkux.supabase.co";
const origin = "https://manu2w2.github.io";
const publishable = process.env.STAGING_PUBLISHABLE_KEY;
assert.ok(publishable?.startsWith("sb_publishable_"));
async function login(email, file, roles) {
  assert.ok(email && file, "Faltan las credenciales de la cuenta de ensayo");
  const password = await readFile(file, "utf8");
  const response = await fetch(url + "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: publishable, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, "La cuenta de staging debe iniciar sesión");
  const session = await response.json();
  assert.ok(roles.includes(session.user.app_metadata.panel_role), "Rol incorrecto para el ensayo");
  return session.access_token;
}
const token = await login(process.env.STAGING_PANEL_EMAIL ?? "test123@example.com",
  process.env.STAGING_PANEL_PASSWORD_FILE, ["finance", "consultants"]);
const admin = await login(process.env.STAGING_ADMIN_EMAIL, process.env.STAGING_ADMIN_PASSWORD_FILE,
  ["technology", "secretary_general"]);

async function rpc(name, body, authorized = true, expected = 200, session = token) {
  const response = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST", headers: { apikey: publishable, "content-type": "application/json",
      ...(authorized ? { authorization: "Bearer " + session } : {}) }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!authorized) {
    assert.ok([401, 403, 404].includes(response.status));
    return;
  }
  assert.equal(response.status, expected, name + " " + (data.code ?? ""));
  return data;
}
const snapshot = (view_name) => rpc("staging_panel_snapshot", { view_name });
const action = (operation, subject, input = {}) => rpc("staging_panel_action", { operation, subject, input },
  true, 200, operation === "delegation_open" ? admin : token);
async function internal(path, init = {}, expected = 200, session = token) {
  const response = await fetch(url + "/functions/v1/" + path, {
    ...init, headers: { ...init.headers, authorization: "Bearer " + session },
  });
  const data = await response.json();
  assert.equal(response.status, expected, path + " " + (data.error ?? ""));
  return data;
}
await rpc("staging_panel_snapshot", { view_name: "registros" }, false);
assert.equal((await snapshot("configuracion")).delegations.is_open, true);

async function request(route, operation, init = {}, expected = 200) {
  const response = await fetch(url + "/functions/v1/" + route + "/" + operation, {
    ...init, headers: { ...init.headers, origin },
  });
  const data = await response.json();
  assert.equal(response.status, expected, route + " " + operation + " " + (data.error ?? ""));
  return data;
}

function submit(route, payload, { receipt = true, key = crypto.randomUUID(), expected = 201 } = {}) {
  const body = new FormData();
  body.set("payload", JSON.stringify(payload));
  if (receipt) body.set("receipt", new Blob(["%PDF-1.5\nComprobante ficticio SMMUN staging\n%%EOF\n"], {
    type: "application/pdf",
  }), "staging.pdf");
  return request(route, "submit", { method: "POST", headers: { "Idempotency-Key": key }, body }, expected);
}

const faculty = "faculty-registration";
const delegations = "delegation-registration";
const run = crypto.randomUUID().slice(0, 8);
const facultyStatus = await request(faculty, "status");
const common = { edition: facultyStatus.edition, unitAmount: facultyStatus.unitAmount,
  consent: true, paymentRevision: facultyStatus.paymentRevision };
const initial = { ...common, kind: "initial", roster: ["Uno", "Dos", "Tres", "Cuatro"].map(firstName => ({ firstName, lastName: "Prueba" })),
  contact: { firstName: "Faculty", lastName: "Prueba", email: "faculty@example.invalid",
    phone: "9991234567", institution: "Escuela ficticia " + run, position: "Docente" } };
const initialKey = crypto.randomUUID();
const group = await submit(faculty, initial, { key: initialKey });
assert.equal((await submit(faculty, initial, { key: initialKey, expected: 200 })).folio, group.folio);
const expansion = await submit(faculty, { ...common, kind: "expansion", folio: group.folio, roster: [{ firstName: "Cinco", lastName: "Prueba" }] });
assert.equal(expansion.folio, group.folio);
const finance = await snapshot("finanzas");
const collective = finance.faculty.filter(row => row.group === group.folio);
assert.equal(collective.length, 2);
const codes = [];
for (const row of collective) {
  const issued = (await action("faculty_approve", row.folio)).codes;
  codes.push(...issued.map(item => item.code));
  assert.equal((await action("faculty_approve", row.folio)).codes.length, 0);
  await rpc("staging_finance_codes", { payment_id: row.folio }, false);
  const saved = await rpc("staging_finance_codes", { payment_id: row.folio });
  assert.equal(saved.length, issued.length);
  assert.ok(issued.every(item => saved.some(entry => entry.name === item.name &&
    entry.code === item.code && entry.status === "Disponible")), "Consulta de códigos por pago");
}
assert.equal(codes.length, 5);

function person(index) {
  const value = Object.fromEntries(Object.keys(fields).map(key => [key, "Prueba"]));
  return Object.assign(value, { firstName: "Staging " + run, lastName: String(index), birthDate: "2005-05-01",
    email: "delegacion@example.invalid", phone: "9991234567", emergencyPhone: "9997654321",
    level: "Universidad/licenciatura" });
}

function preferencesFor({ options, requirements }) {
  return Object.entries(Object.groupBy(options, option => option.committee))
    .slice(0, requirements.maxCommitteePreferences)
    .map(([committee, choices]) => ({
      committee, ids: choices.slice(0, requirements.maxDelegationPreferences).map(option => option.id),
    }));
}

async function register(count, officialCodes, index) {
  const status = await request(delegations, "status?people=" + count + "&official=" + !!officialCodes.length);
  assert.equal(status.open, true);
  assert.equal(status.state, "open");
  const preferences = preferencesFor(status);
  assert.ok(preferences.length);
  const payload = { participants: Array.from({ length: count }, (_, offset) => person(index + offset)),
    preferences, codes: officialCodes, edition: status.edition, startsOn: status.startsOn, waitlisted: false, amount: status.amount,
    rulesVersion: status.rulesVersion, paymentRevision: status.paymentRevision, consentVersion: status.consentVersion,
    consent: true };
  const key = crypto.randomUUID();
  const receipt = status.paymentRequired;
  assert.equal(receipt, !officialCodes.length);
  const entry = await submit(delegations, payload, { key, receipt });
  assert.equal((await submit(delegations, payload, { key, receipt, expected: 200 })).folio, entry.folio);
  if (receipt) await action("participant_approve", entry.folio);
  return { ...entry, preferences, payload };
}

const individual = await register(1, [], 1);
const pair = await register(2, [], 2);
const collectiveIndividual = await register(1, [codes[0]], 4);
const collectivePair = await register(2, codes.slice(1, 3), 5);
for (const row of collective) {
  const saved = await rpc("staging_finance_codes", { payment_id: row.folio });
  assert.ok(saved.every(item => item.status === (codes.slice(0, 3).includes(item.code) ? "Utilizado" : "Disponible")));
}
const invalid = await submit(delegations, collectivePair.payload, { receipt: false, expected: 422 });
assert.equal(invalid.error, "invalid_codes");
await action("reserve", individual.folio, { representation: individual.preferences[0].ids[0] });
await action("confirm", individual.folio, { expected: individual.preferences[0].ids[0] });

const receiptPath = await rpc("staging_panel_receipt_path", { kind: "participant", folio: individual.folio });
assert.ok(receiptPath);
const privateObject = await fetch(url + "/storage/v1/object/public/delegation-receipts/" + receiptPath);
assert.ok(!privateObject.ok, "Un comprobante no debe aceptar lectura pública");
const signReceipt = await fetch(url + "/storage/v1/object/sign/delegation-receipts/" + receiptPath, {
  method: "POST",
  headers: { apikey: publishable, authorization: "Bearer " + token, "content-type": "application/json" },
  body: JSON.stringify({ expiresIn: 60 }),
});
assert.equal(signReceipt.status, 200, "Finanzas debe poder generar un enlace temporal");
const { signedURL } = await signReceipt.json();
assert.equal((await fetch(url + "/storage/v1" + signedURL)).status, 200);

const free = new Set((await snapshot("catalogo")).representations
  .filter(row => row.state === "Libre" && row.assignment_capacity === 1).map(row => row.id));
const commonChoice = pair.preferences.flatMap(choice => choice.ids)
  .find(id => free.has(id) && collectivePair.preferences.some(choice => choice.ids.includes(id)) && id !== individual.preferences[0].ids[0]);
assert.ok(commonChoice);
const reservations = await Promise.allSettled([pair, collectivePair].map(entry =>
  action("reserve", entry.folio, { representation: commonChoice })));
assert.equal(reservations.filter(outcome => outcome.status === "fulfilled").length, 1);
const winner = reservations[0].status === "fulfilled" ? pair : collectivePair;
await action("cancel", winner.folio, { reason: "Verificación sintética de liberación" });

const manualStatus = await internal(delegations + "/manual-status?people=1");
assert.equal(manualStatus.edition, facultyStatus.edition);
const manualKey = crypto.randomUUID();
const manualBody = new FormData();
manualBody.set("payload", JSON.stringify({ ...individual.payload, participants: [person(9)],
  preferences: preferencesFor(manualStatus) }));
manualBody.set("receipt", new Blob(["%PDF-1.5\nPrueba manual\n%%EOF\n"], { type: "application/pdf" }), "staging.pdf");
let manual;
await action("delegation_open", "", { open: false });
try {
  assert.equal((await request(delegations, "status")).open, false);
  const closed = await submit(delegations, individual.payload, { expected: 409 });
  assert.ok(closed.error);
  manual = await internal(delegations + "/manual-submit", {
    method: "POST", headers: { "Idempotency-Key": manualKey }, body: manualBody,
  }, 201);
  assert.equal((await request(delegations, "status")).open, false);
} finally {
  await action("delegation_open", "", { open: true });
}
assert.equal((await internal("staging-panel-users", {}, 200, admin)).some(user => user.self), true);
const batch = await rpc("staging_panel_batch", {});
assert.ok(batch.examined >= 1);
assert.ok(batch.placed >= 1);
const registrations = await snapshot("registros");
assert.equal(registrations.find(row => row.folio === individual.folio).confirmed, true);
assert.ok([pair, collectiveIndividual, collectivePair].every(entry => registrations.some(row => row.folio === entry.folio)));
console.log(JSON.stringify({ faculty: group.folio, individual: individual.folio, pair: pair.folio,
  collectiveIndividual: collectiveIndividual.folio, collectivePair: collectivePair.folio, manual: manual.folio, batch }));
