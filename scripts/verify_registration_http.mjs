import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { fields } from "../supabase/functions/delegation-registration/validation.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const tempDirectory = resolve(tmpdir());
const workdir = mkdtempSync(join(tempDirectory, "smmun-http-"));
const projectId = `smmun-http-${crypto.randomUUID().slice(0, 8)}`;
const database = `supabase_db_${projectId}`;
const intakePassword = crypto.randomUUID();
const origin = "http://localhost:5173";
const edition = "staging-2027";
const localConfig = join(workdir, "supabase");

function supabase(...args) {
  return execFileSync(process.execPath,
    [join(root, "node_modules/supabase/dist/supabase.js"), ...args, "--workdir", workdir],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

mkdirSync(localConfig);
cpSync(join(root, "supabase/migrations"), join(localConfig, "migrations"), { recursive: true });
for (const name of ["_shared", "delegation-registration", "faculty-registration"]) {
  cpSync(join(root, "supabase/functions", name), join(localConfig, "functions", name), {
    recursive: true,
    filter: (path) => !path.split(/[\\/]/).at(-1).startsWith("."),
  });
}
writeFileSync(join(localConfig, "config.toml"), `project_id = "${projectId}"
[api]
port = 55321
auto_expose_new_tables = false
[db]
port = 55322
shadow_port = 55320
major_version = 17
[db.seed]
enabled = false
[studio]
enabled = false
[local_smtp]
enabled = false
[analytics]
enabled = false
[auth]
site_url = "${origin}"
[functions.delegation-registration]
verify_jwt = false
[functions.faculty-registration]
verify_jwt = false
`);
writeFileSync(join(localConfig, "functions/.env"), `DELEGATION_EDITION=${edition}
DELEGATION_ORIGIN=${origin}
DELEGATION_DATABASE_URL=postgresql://http_intake:${intakePassword}@db:5432/postgres
FACULTY_EDITION=${edition}
FACULTY_ORIGIN=${origin}
FACULTY_DATABASE_URL=postgresql://http_faculty:${intakePassword}@db:5432/postgres
`, { mode: 0o600 });

try {
  supabase("start", "--exclude", "realtime,postgres-meta,logflare,vector");
  const { API_URL: url, ANON_KEY: anonKey, SERVICE_ROLE_KEY: adminKey } = JSON.parse(supabase("status", "-o", "json"));
  const endpoint = new URL(url);
  assert.ok(["127.0.0.1", "localhost"].includes(endpoint.hostname) && endpoint.port === "55321",
    "La prueba requiere el stack desechable local.");
  assert.ok(anonKey && adminKey, "Faltan las claves del stack local.");
  execFileSync("docker", ["exec", "-i", database, "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"], {
    input: `
      create role http_intake login password '${intakePassword}' in role delegation_intake;
      create role http_faculty login password '${intakePassword}' in role faculty_intake;
      insert into faculty.editions (edition, is_open, unit_amount, instructions, privacy_url)
      values ('${edition}', true, 12500, 'Prueba', '/privacidad/');
      insert into delegation.editions (edition, is_open, starts_on, individual_amount, pair_amount,
        payment_instructions, rules_url, privacy_url, rules_version) values
      ('${edition}', true, '2027-05-25', 30000, 60000, 'Pago ficticio',
       '/recursos/', '/privacidad/', 'v1');
      update delegation.registration_settings set clabe='012345678901234567' where edition='${edition}';
      insert into catalog.representations
          (edition, committee, representation_name, representation_type, allows_co_delegation)
      select '${edition}', (array['CSNU','MAJOR','FIDA'])[committee], (array['Estados Unidos Mexicanos','República de Colombia','República Francesa'])[country], 'País', true
      from generate_series(1,3) committee cross join generate_series(1,3) country;
    `,
    stdio: ["pipe", "ignore", "inherit"],
  });

  async function registration(path, expected, init = {}, service = "delegation-registration") {
    const response = await fetch(`${url}/functions/v1/${service}/${path}`, {
      ...init, headers: { ...init.headers, origin }, signal: AbortSignal.timeout(45_000),
    });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const result = await response.json();
    assert.equal(response.status, expected, `${service}/${path}: ${result.error ?? "estado inesperado"}`);
    return result;
  }

  await registration("status?people=3", 400);
  await registration("status?people=1&official=yes", 400);
  const summary = await registration("status", 200);
  assert.deepEqual(summary, { open: true, state: "open", edition: "SMMUN 2027 · Prueba" });
  const status = await registration("status?people=1&official=false", 200);
  assert.equal(status.edition, summary.edition);
  assert.equal(status.paymentRequired, true);
  assert.equal(status.clabe, "012345678901234567");
  assert.equal(status.requirements.minAge, 11);
  assert.equal(status.privacyVersion, undefined);
  assert.equal(status.options.find(option => option.name === "República de Colombia").emoji, "🇨🇴");
  const official = await registration("status?people=2&official=true", 200);
  assert.equal(official.paymentRequired, false);
  assert.equal(official.amount, null);
  const lookup = (key, service) => registration("submission-status", 200,
    { method: "POST", headers: { "Idempotency-Key": key } }, service);
  const rank = catalog => Object.entries(Object.groupBy(catalog, option => option.committee))
    .map(([committee, options]) => ({ committee, ids: options.map(option => option.id) }));
  const preferences = rank(status.options);
  assert.equal(preferences.length, 3);
  const person = Object.assign(Object.fromEntries(Object.keys(fields).map(key => [key, "Ficticio"])), {
    birthDate: "2016-05-25", email: "o'connor@example.invalid", phone: "9991234567", emergencyPhone: "9997654321",
    level: "Universidad/licenciatura",
  });
  const payload = { participants: [person], preferences, codes: [], edition: status.edition,
    startsOn: status.startsOn, waitlisted: false, amount: status.amount, rulesVersion: status.rulesVersion,
    paymentRevision: status.paymentRevision, consentVersion: status.consentVersion,
    consent: true };
  const receipt = "%PDF-1.5\nComprobante ficticio de la prueba HTTP\n%%EOF\n";
  const key = crypto.randomUUID();
  const submit = (expected, data = payload, requestKey = key, service, attach = true) => {
    const body = new FormData();
    body.set("payload", JSON.stringify(data));
    if (attach) body.set("receipt", new Blob([receipt], { type: "application/octet-stream" }), "ficticio.pdf");
    return registration("submit", expected, { method: "POST", headers: { "Idempotency-Key": requestKey }, body }, service);
  };
  assert.deepEqual(await lookup(key), { state: "pending" });
  assert.equal((await submit(409, { ...payload, paymentRevision: "old" })).error, "review_changed");
  assert.equal((await submit(409, { ...payload, participants: [{ ...person, birthDate: "2016-05-26" }] })).error, "ineligible");
  const received = await submit(201);
  assert.match(received.receivedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(await lookup(key), { ...received, state: "received" });
  assert.match(received.folio, /^[\da-f-]{36}$/i);
  assert.equal(received.waitlisted, false);
  assert.deepEqual(await submit(200), received);

  const pair = await registration("status?people=2", 200);
  assert.equal((await submit(409, { ...payload, amount: pair.amount, participants: [person, person] },
    crypto.randomUUID())).error, "preferences_changed");
  const joint = await submit(201, { ...payload, amount: pair.amount, preferences: rank(pair.options),
    participants: [person, { ...person, email: "pareja@example.invalid", specificNeeds: "Apoyo" }] }, crypto.randomUUID());
  assert.match(joint.folio, /^[\da-f-]{36}$/i);
  assert.notEqual(joint.folio, received.folio);
  assert.equal((await registration("code", 422, { method: "POST", body: JSON.stringify({ code: "corto" }) })).error, "invalid_codes");
  const faculty = "faculty-registration";
  const facultyStatus = await registration("status", 200, {}, faculty);
  assert.equal(facultyStatus.open, true);
  assert.equal(facultyStatus.edition, status.edition);
  assert.equal(facultyStatus.clabe, status.clabe);
  assert.equal(facultyStatus.paymentRequired, undefined);
  assert.deepEqual(await registration("fees", 200, {}, faculty), { edition: status.edition, individual: 30000,
    codelegation: 60000, officialPerPerson: 12500, minRosterSize: 4 });
  const base = { edition: facultyStatus.edition, unitAmount: facultyStatus.unitAmount,
    paymentRevision: facultyStatus.paymentRevision, consent: true };
  const initial = { ...base, kind: "initial", roster: ["María José", "Dos", "Tres", "Cuatro"].map(firstName => ({ firstName, lastName: "de la Cruz Pérez" })),
    contact: { firstName: "Prueba", lastName: "Ficticia", email: "faculty@example.invalid",
      phone: "9991234567", institution: "Escuela", position: "Docente" } };
  const facultyKey = crypto.randomUUID();
  assert.equal((await submit(422, initial, facultyKey, faculty, false)).error, "invalid_receipt");
  const changed = await submit(409, { ...initial, edition: "Anterior" }, facultyKey, faculty);
  assert.deepEqual(changed, { error: "review_changed", status: facultyStatus });
  const group = await submit(201, initial, facultyKey, faculty);
  assert.match(group.folio, /^[\da-f-]{36}$/i);
  assert.deepEqual(await submit(200, initial, facultyKey, faculty), group);
  const expansion = { ...base, kind: "expansion", folio: group.folio, roster: [{ firstName: "Cinco", lastName: "Pérez" }] };
  assert.deepEqual(await lookup(facultyKey, faculty), { state: "received", ...group });
  const expansionKey = crypto.randomUUID();
  assert.equal((await submit(422, expansion, expansionKey, faculty, false)).error, "invalid_receipt");
  const added = await submit(201, expansion, expansionKey, faculty);
  assert.equal(added.folio, group.folio);
  assert.deepEqual(await lookup(expansionKey, faculty), { state: "received", ...added });
  for (const service of ["delegation-registration", faculty]) {
    assert.equal((await registration("manual-submit", 401, { method: "POST" }, service)).error, "unauthorized");
  }

  const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
  const admin = createClient(url, adminKey, { auth });
  const email = "finanzas@example.invalid";
  const password = crypto.randomUUID();
  const { error: createError } = await admin.auth.admin.createUser({ email, password, email_confirm: true,
    app_metadata: { panel_role: "finance", staging_operator: true } });
  assert.ifError(createError);

  const anonymous = createClient(url, anonKey, { auth });
  const finance = createClient(url, anonKey, { auth });
  const args = { kind: "participant", folio: received.folio };
  const route = "staging_panel_receipt_path";
  assert.ok((await anonymous.rpc(route, args)).error, "El rol anónimo consultó la ruta del comprobante.");
  const { data: login, error: signInError } = await finance.auth.signInWithPassword({ email, password });
  assert.ifError(signInError);
  const headers = { authorization: "Bearer " + login.session.access_token };
  await registration("manual-status", 200, { headers });
  await registration("manual-submit", 422, { method: "POST", headers }, faculty);
  let payment;
  for (const [view_name, folios] of [["registros", [received.folio, joint.folio]], ["delegaciones", [group.folio]]]) {
    const { data, error } = await finance.rpc("staging_panel_snapshot", { view_name });
    assert.ifError(error);
    assert.deepEqual(data.map(row => row.folio).sort(), folios.sort());
    if (view_name === "delegaciones") payment = data[0].requests.find(item => item.kind === "initial");
    else assert.ok(data.every(row => row.responsible === null));
  }
  const issued = await finance.rpc("staging_panel_action", { operation: "faculty_approve", subject: payment.id });
  assert.ifError(issued.error);
  const codes = issued.data.codes.slice(0, 2).map(item => item.code);
  const checkCode = expected => registration("code", expected, { method: "POST", body: JSON.stringify({ code: codes[0] }) });
  assert.deepEqual(await checkCode(200), { ...initial.roster[0], delegationName: initial.contact.institution });
  const officialKey = crypto.randomUUID();
  const approved = await submit(201, { ...payload, amount: null, codes, participants: [person, person],
    preferences: rank(official.options) }, officialKey, undefined, false);
  assert.deepEqual(await lookup(officialKey), { state: "received", ...approved });
  assert.equal((await checkCode(422)).error, "invalid_codes");
  const { data: objectPath, error: rpcError } = await finance.rpc(route, args);
  assert.ifError(rpcError);
  assert.match(objectPath, /^[\da-f-]{36}$/i);
  const bucket = "delegation-receipts";
  assert.ok((await anonymous.storage.from(bucket).createSignedUrl(objectPath, 60)).error,
    "El rol anónimo pudo firmar el comprobante privado.");
  const { data: signed, error: storageError } = await finance.storage.from(bucket).createSignedUrl(objectPath, 60);
  assert.ifError(storageError);
  assert.equal(new URL(signed.signedUrl).origin, endpoint.origin);
  const download = await fetch(signed.signedUrl, { signal: AbortSignal.timeout(15_000) });
  assert.equal(download.status, 200);
  assert.equal(await download.text(), receipt);
  function changeSettings(statement) {
    execFileSync("docker", ["exec", "-i", database, "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
      { input: statement, stdio: ["pipe", "ignore", "inherit"] });
  }
  changeSettings("update delegation.registration_settings set clabe=null where edition='staging-2027';");
  const refreshed = await submit(409, initial, crypto.randomUUID(), faculty);
  assert.equal(refreshed.error, "review_changed");
  assert.equal(refreshed.status.clabe, null);
  assert.equal(refreshed.status.instructions, facultyStatus.instructions);
  assert.equal((await submit(409, payload, crypto.randomUUID())).error, "review_changed");
  changeSettings("update delegation.registration_settings set receipt_extensions='{jpeg}' where edition='staging-2027';");
  const policyChange = await submit(409, initial, crypto.randomUUID(), faculty);
  assert.equal(policyChange.error, "review_changed");
  assert.deepEqual(policyChange.status.requirements.receiptExtensions, ["jpeg"]);
  assert.equal((await submit(422, { ...initial, paymentRevision: policyChange.status.paymentRevision },
    crypto.randomUUID(), faculty)).error, "invalid_receipt");
  assert.equal((await submit(409, payload, crypto.randomUUID())).error, "review_changed");
  changeSettings("insert into delegation.modality_limits values ('staging-2027',1,false,'waitlist');");
  const waiting = await registration("status?people=1&official=false", 200);
  assert.equal(waiting.state, "waitlist");
  assert.equal(waiting.paymentRequired, false);
  const waitKey = crypto.randomUUID();
  const waitlisted = await submit(201, { ...payload, waitlisted: true, amount: null,
    paymentRevision: waiting.paymentRevision }, waitKey, undefined, false);
  assert.equal(waitlisted.waitlisted, true);
  changeSettings("update delegation.editions set is_open=false; update faculty.editions set is_open=false;");
  assert.deepEqual(await lookup(waitKey), { state: "received", ...waitlisted });
  assert.deepEqual(await lookup(expansionKey, faculty), { state: "received", ...added });
  assert.equal((await registration("fees", 200, {}, faculty)).individual, status.amount);
  console.log("Ambos registros, consultas de folio, códigos oficiales, espera y comprobante privado verificados por HTTP.");
} finally {
  supabase("stop", "--no-backup");
  assert.equal(dirname(resolve(workdir)), tempDirectory);
  rmSync(workdir, { recursive: true });
}
