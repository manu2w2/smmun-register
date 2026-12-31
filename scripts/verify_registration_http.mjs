import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { hash } from "../supabase/functions/_shared/intake.ts";
import { syncLockKey } from "../supabase/functions/catalog-sync/catalog.mjs";
import { fields, validateSubmission } from "../supabase/functions/delegation-registration/validation.ts";
import { validateFaculty } from "../supabase/functions/faculty-registration/validation.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const tempDirectory = resolve(tmpdir());
const workdir = mkdtempSync(join(tempDirectory, "smmun-http-"));
const projectId = `smmun-http-${crypto.randomUUID().slice(0, 8)}`;
const database = `supabase_db_${projectId}`;
const intakePassword = crypto.randomUUID();
const origin = "http://localhost:5173";
const qaOrigin = "https://qa.smmun.com";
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
DELEGATION_ORIGIN=${origin},${qaOrigin}
DELEGATION_DATABASE_URL=postgresql://http_intake:${intakePassword}@db:5432/postgres
FACULTY_EDITION=${edition}
FACULTY_ORIGIN=${origin},${qaOrigin}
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
      update delegation.registration_settings set clabe='012345678901234567',display_name='Modelo de prueba' where edition='${edition}';
      insert into mail.settings values ('${edition}', 'test');
      insert into catalog.representations
          (edition, committee, representation_name, representation_type, allows_co_delegation)
      select '${edition}', (array['CSNU','MAJOR','FIDA'])[committee], (array['Estados Unidos Mexicanos','República de Colombia','República Francesa'])[country], 'País', true
      from generate_series(1,3) committee cross join generate_series(1,3) country;
    `,
    stdio: ["pipe", "ignore", "inherit"],
  });

  async function registration(path, expected, init = {}, service = "delegation-registration") {
    const response = await fetch(`${url}/functions/v1/${service}/${path}`, {
      ...init, headers: { origin, ...init.headers }, signal: AbortSignal.timeout(45_000),
    });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const result = await response.json();
    assert.ok([expected].flat().includes(response.status), `${service}/${path}: ${result.error ?? response.status}`);
    return result;
  }

  // Kong local responde al preflight y reemplaza los encabezados CORS de la función.
  for (const service of ["delegation-registration", "faculty-registration"]) {
    await registration("status", 200, { headers: { origin: qaOrigin } }, service);
    const denied = await registration("status", 403, { headers: { origin: qaOrigin + ".invalid" } }, service);
    assert.equal(denied.error, "origin");
  }

  await registration("status?people=3", 400);
  await registration("status?people=1&official=yes", 400);
  const summary = await registration("status", 200);
  assert.deepEqual(summary, { open: true, state: "open", edition: "SMMUN 2027 · Prueba" });
  const status = await registration("status?people=1&official=false", 200);
  assert.equal(status.edition, summary.edition);
  assert.equal(status.displayName, "Modelo de prueba");
  assert.equal(status.paymentRequired, true);
  assert.equal(status.clabe, "012345678901234567");
  assert.equal(status.requirements.minAge, 11);
  assert.equal(status.privacyVersion, undefined);
  const colombia = status.options.find(option => option.committee === "CSNU" && option.abbreviation === "Colombia");
  assert.equal(colombia.type, "Países y candidatas");
  assert.equal(colombia.emoji, "🇨🇴");
  assert.equal(colombia.name, "República de Colombia — Esperanza Hernández Delgado (Colombia)");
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
  const submit = (expected, data = payload, requestKey = key, service, attach = true, filename = "ficticio.pdf") => {
    const body = new FormData();
    body.set("payload", JSON.stringify(data));
    if (typeof attach === "string") body.set("receipt", attach);
    else if (attach) body.set("receipt", new Blob([receipt], { type: "application/octet-stream" }), filename);
    return registration("submit", expected, { method: "POST", headers: { "Idempotency-Key": requestKey }, body }, service);
  };
  const invalidKey = crypto.randomUUID();
  const invalid = { ...payload, participants: [{ ...person, email: "invalid" }] };
  const rejection = await submit(422, invalid, invalidKey);
  assert.deepEqual(rejection, { state: "rejected", error: "invalid_field", field: "email", index: 0 });
  assert.deepEqual(await submit(422, invalid, invalidKey), rejection);
  assert.deepEqual(await submit(409, invalid, invalidKey, undefined, true, "ficticio.png"), { error: "key_conflict" });
  assert.deepEqual(await submit(409, invalid, invalidKey, undefined, false), { error: "key_conflict" });
  assert.deepEqual(await submit(409, payload, invalidKey), { error: "key_conflict" });
  assert.deepEqual(await lookup(invalidKey), { state: "rejected" });
  const missing = crypto.randomUUID();
  assert.deepEqual(await lookup(missing), { state: "rejected" });
  assert.deepEqual(await submit(409, payload, missing), { state: "rejected", error: "submission_rejected" });
  assert.equal((await submit(409, { ...payload, paymentRevision: "old" }, crypto.randomUUID())).error, "review_changed");
  assert.equal((await submit(409, { ...payload, participants: [{ ...person, birthDate: "2016-05-26" }] }, crypto.randomUUID())).error, "ineligible");
  // Keep the Sheets session open across registration, then hold its actual write transaction.
  const sync = spawn("docker", ["exec", "-i", database, "psql", "-XqAt", "-U", "supabase_admin", "-d", "postgres",
    "-v", "ON_ERROR_STOP=1"], { stdio: ["pipe", "pipe", "inherit"] });
  const done = once(sync, "close");
  const lines = createInterface({ input: sync.stdout })[Symbol.asyncIterator]();
  const syncKey = `hashtextextended('${syncLockKey(edition)}',0)`;
  const apply = `catalog.import_representations('${edition}',
    '[{"source_line":2,"committee":"Prueba","representation_name":"Extra","representation_type":"País","allows_co_delegation":true}]',
    true,true)`;
  let concurrent;
  try {
    sync.stdin.write(`set role catalog_sync; select pg_try_advisory_lock(${syncKey});\n`);
    assert.equal((await lines.next()).value, "t");
    changeSettings(`set lock_timeout='300ms';
      do $$ begin
        assert not pg_try_advisory_lock(${syncKey});
        begin
          perform ${apply};
          raise exception 'Importación manual durante la lectura de Sheets';
        exception when lock_not_available then null; end;
      end $$;`);
    concurrent = await Promise.all([submit([200, 201, 202]), submit([200, 201, 202])]);
    sync.stdin.write(`begin; set local lock_timeout='2s'; select ${apply}->>'escritas';\n`);
    assert.equal((await lines.next()).value, "1");
    changeSettings(`begin;
      set local lock_timeout='300ms';
      do $$
      declare k uuid := gen_random_uuid(); claim jsonb;
      begin
        claim := delegation.reserve_submission(k,'${edition}',null,'lock-test',false,null);
        assert claim ? 'ticket';
        begin
          perform delegation.finish_submission(k,(claim->>'ticket')::uuid,'{}','{}',null);
          raise exception 'El registro consultó el catálogo durante una escritura';
        exception when lock_not_available then null; end;
      end $$;
      rollback;`);
  } finally {
    sync.stdin.end();
    await done;
  }
  const received = concurrent.find(result => result.folio);
  assert.ok(received);
  assert.ok(concurrent.every(result => result.state === "pending" || result.folio === received.folio));
  assert.deepEqual(await submit(409, { ...payload, amount: 1 }), { error: "key_conflict" });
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
  assert.equal(facultyStatus.displayName, status.displayName);
  assert.equal(facultyStatus.clabe, status.clabe);
  assert.equal(facultyStatus.paymentRequired, undefined);
  assert.deepEqual(await registration("fees", 200, {}, faculty), { edition: status.edition, individual: 30000,
    codelegation: 60000, officialPerPerson: 12500, minRosterSize: 4 });
  const base = { edition: facultyStatus.edition, unitAmount: facultyStatus.unitAmount,
    paymentRevision: facultyStatus.paymentRevision, consent: true };
  const initial = { ...base, kind: "initial", roster: ["María José", "Dos", "Tres", "Cuatro"].map(firstName => ({ firstName, lastName: "de la Cruz Pérez" })),
    contact: { firstName: "Prueba", lastName: "Ficticia", email: "faculty@example.invalid",
      phone: "9991234567", institution: "Escuela", position: "Docente" } };
  for (const service of ["delegation-registration", faculty]) {
    const oversizedKey = crypto.randomUUID();
    const body = new Uint8Array(11_000_001);
    const send = expected => registration("submit", expected,
      { method: "POST", headers: { "Idempotency-Key": oversizedKey }, body }, service);
    assert.deepEqual(await send(413), { state: "rejected", error: "too_large" });
    body[body.length - 1] = 1;
    assert.deepEqual(await send(409), { error: "key_conflict" });
    body[body.length - 1] = 0;
    assert.deepEqual(await send(409), { error: "key_conflict" });
    assert.deepEqual(await lookup(oversizedKey, service), { state: "rejected" });
  }
  const malformedKey = crypto.randomUUID();
  const malformed = (expected, raw) => {
    const body = new FormData();
    body.set("payload", raw);
    return registration("submit", expected, { method: "POST", headers: { "Idempotency-Key": malformedKey }, body }, faculty);
  };
  const malformedResult = await malformed(422, "{");
  assert.deepEqual(malformedResult, { state: "rejected", error: "invalid_submission" });
  assert.deepEqual(await malformed(422, "{"), malformedResult);
  assert.deepEqual(await malformed(409, "["), { error: "key_conflict" });
  assert.deepEqual(await submit(409, initial, malformedKey, faculty), { error: "key_conflict" });
  const facultyKey = crypto.randomUUID();
  assert.equal((await submit(422, initial, crypto.randomUUID(), faculty, false)).error, "invalid_receipt");
  const changed = await submit(409, { ...initial, edition: "Anterior" }, crypto.randomUUID(), faculty);
  assert.deepEqual(changed, { error: "review_changed", state: "rejected", status: facultyStatus });
  assert.deepEqual(await submit(409, { ...initial, edition: "Anterior", paymentRevision: undefined },
    crypto.randomUUID(), faculty, false), changed);
  const creates = await Promise.all([1, 2].map(() => submit([200, 201, 202], initial, facultyKey, faculty)));
  const group = creates.find(result => result.folio);
  assert.ok(group);
  assert.ok(creates.every(result => result.state === "pending" || result.folio === group.folio));
  assert.match(group.folio, /^[\da-f-]{36}$/i);
  assert.deepEqual(await submit(200, initial, facultyKey, faculty), group);
  for (const [service, data, acceptedKey, confirmation] of [
    ["delegation-registration", payload, key, received], [faculty, initial, facultyKey, group],
  ]) {
    const rejectedKey = crypto.randomUUID();
    const sendFile = (expected, id, name) => submit(expected, data, id, service, true, name);
    const invalidFile = await sendFile(422, rejectedKey, "receipt.png");
    assert.deepEqual(invalidFile, { state: "rejected", error: "invalid_receipt" });
    const textKey = crypto.randomUUID();
    assert.deepEqual(await submit(422, data, textKey, service, ""), invalidFile);
    assert.deepEqual(await submit(422, data, textKey, service, ""), invalidFile);
    assert.deepEqual(await submit(409, data, textKey, service, "texto"), { error: "key_conflict" });
    assert.deepEqual(await submit(409, data, textKey, service, false), { error: "key_conflict" });
    const oldPrice = service === faculty ? { unitAmount: data.unitAmount + 1 } : { amount: data.amount + 1 };
    for (const stale of [oldPrice, { edition: "Anterior" }, { paymentRevision: "old" }]) {
      const result = await submit(409, { ...data, ...stale }, crypto.randomUUID(), service, true, "receipt.png");
      assert.deepEqual(await submit(409, { ...data, ...stale }, crypto.randomUUID(), service, "texto"), result);
      assert.deepEqual(result, { state: "rejected", error: "review_changed",
        ...(service === faculty ? { status: facultyStatus } : {}) });
    }
    assert.deepEqual(await sendFile(422, rejectedKey, "renamed.PNG"), invalidFile);
    assert.deepEqual(await sendFile(409, rejectedKey, "receipt.pdf"), { error: "key_conflict" });
    const unsupportedKey = crypto.randomUUID();
    assert.deepEqual(await sendFile(422, unsupportedKey, "receipt.jp2"), invalidFile);
    assert.deepEqual(await sendFile(422, unsupportedKey, "renamed.JP2"), invalidFile);
    assert.deepEqual(await sendFile(409, unsupportedKey, "receipt.7z"), { error: "key_conflict" });
    assert.deepEqual(await sendFile(409, unsupportedKey, "receipt"), { error: "key_conflict" });
    assert.deepEqual(await sendFile(409, acceptedKey, "receipt.png"), { error: "key_conflict" });
    assert.deepEqual(await sendFile(200, acceptedKey, "renamed.PDF"), confirmation);
    assert.deepEqual(await lookup(acceptedKey, service), { state: "received", ...confirmation });
  }
  const expansion = { ...base, kind: "expansion", folio: group.folio, roster: [{ firstName: "Cinco", lastName: "Pérez" }] };
  assert.deepEqual(await lookup(facultyKey, faculty), { state: "received", ...group });
  const expansionKey = crypto.randomUUID();
  assert.equal((await submit(422, expansion, crypto.randomUUID(), faculty, false)).error, "invalid_receipt");
  const added = await submit(201, expansion, expansionKey, faculty);
  assert.equal(added.folio, group.folio);
  assert.deepEqual(await lookup(expansionKey, faculty), { state: "received", ...added });

  // Commit only once the second session is waiting on the first.
  async function runWhileLocked(blocker, statement, delay = 0) {
    const lock = spawn("docker", ["exec", "-i", database, "psql", "-XqAt", "-U", "supabase_admin", "-d", "postgres",
      "-v", "ON_ERROR_STOP=1"], { stdio: ["pipe", "pipe", "inherit"] });
    const released = once(lock, "close");
    const ready = createInterface({ input: lock.stdout })[Symbol.asyncIterator]();
    lock.stdin.end(`begin;
      set local statement_timeout='10s';
      ${blocker};
      do $$ begin
        while not exists(select from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid))) loop
          perform pg_stat_clear_snapshot();
          perform pg_sleep(0.01);
        end loop;
        perform pg_sleep(${delay});
      end $$;
      commit;`);
    assert.equal((await ready.next()).value, "locked");
    changeSettings(statement);
    assert.equal((await released)[0], 0);
  }
  function checkExpiryWhileLocked(row, statement) {
    return runWhileLocked(`select 'locked' from ${row} for update`, statement, 0.6);
  }
  for (const data of [initial, expansion]) {
    const row = data === initial ? `faculty.editions where edition='${edition}'` : `faculty.groups where folio='${group.folio}'`;
    await checkExpiryWhileLocked(row, `begin;
      do $$
      declare k uuid := gen_random_uuid(); claim jsonb; result jsonb;
      begin
        claim := faculty.reserve_submission(k,'${edition}',null,'expiry',true,null);
        insert into storage.objects(bucket_id,name) values ('delegation-receipts',claim->>'path');
        update delegation.submission_attempts set expires_at=clock_timestamp()+interval '500 milliseconds'
          where api='faculty' and request_key=k;
        result := faculty.finish_submission(k,(claim->>'ticket')::uuid,$payload$${JSON.stringify(data)}$payload$,'{}',null);
        assert result='{"state":"rejected","error":"submission_rejected"}'::jsonb;
        assert faculty.submission_status(k)='{"state":"rejected"}'::jsonb;
        assert not exists(select from faculty.requests where idempotency_key=k);
        assert (select count(*)=1 from faculty.groups where edition='${edition}');
      end $$;
      rollback;`);
  }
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
  assert.deepEqual(await registration("manual-status", 200, { headers }), status);
  await registration("manual-status?people=3", 400, { headers });
  await registration("manual-status?people=1&official=yes", 400, { headers });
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
  changeSettings("insert into delegation.modality_limits values ('staging-2027',1,true,'closed'),('staging-2027',2,true,'upcoming');");
  assert.equal((await registration("status", 200)).open, true);
  assert.deepEqual(await checkCode(422), { error: "invalid_codes" });
  changeSettings("update delegation.modality_limits set state='waitlist' where edition='staging-2027' and official and people=2;");
  assert.deepEqual(await checkCode(200), { ...initial.roster[0], delegationName: initial.contact.institution });
  changeSettings("update delegation.editions set is_open=false where edition='staging-2027';");
  assert.deepEqual(await checkCode(422), { error: "invalid_codes" });
  changeSettings("update delegation.editions set is_open=true where edition='staging-2027'; delete from delegation.modality_limits where edition='staging-2027';");
  assert.deepEqual(await checkCode(200), { ...initial.roster[0], delegationName: initial.contact.institution });
  const officialData = { ...payload, amount: null, codes, participants: [person, person], preferences: rank(official.options) };
  const individual = await registration("status?people=1&official=true", 200);
  const manualOfficial = { ...payload, amount: null, codes: codes.slice(0, 1), preferences: rank(individual.options) };
  for (const data of [officialData, manualOfficial]) {
    const digests = await Promise.all(data.codes.map(hash));
    const actor = data === manualOfficial ? `'${login.user.id}'` : "null";
    const row = `delegation.official_codes where digest='${digests.toSorted().at(-1)}'`;
    await checkExpiryWhileLocked(row, `do $$
      declare
        k uuid := gen_random_uuid();
        ids text[] := array['${digests.join("','")}'];
        claim jsonb;
        result jsonb;
      begin
        claim := delegation.reserve_submission(k,'${edition}',${actor},'expiry',false,null);
        assert claim ? 'ticket';
        update delegation.submission_attempts set expires_at=clock_timestamp()+interval '500 milliseconds'
          where api='delegation' and request_key=k;
        result := delegation.finish_submission(k,(claim->>'ticket')::uuid,
          $payload$${JSON.stringify(validateSubmission(data).data)}$payload$,ids,null);
        assert result='{"state":"rejected","error":"submission_rejected"}'::jsonb;
        assert delegation.reserve_submission(k,null,${actor},null,false,null)='{"state":"rejected"}'::jsonb;
        assert not exists(select from delegation.submissions where idempotency_key=k);
        assert (select count(*)=cardinality(ids) from delegation.official_codes
          where digest=any(ids) and submission is null and not revoked);
      end $$;`);
  }
  const competitors = [crypto.randomUUID(), crypto.randomUUID()];
  const responses = await Promise.all(competitors.map(id => submit([201, 422], officialData, id, undefined, false)));
  const winner = responses.findIndex(result => result.folio);
  assert.ok(winner >= 0);
  assert.deepEqual(responses[1 - winner], { state: "rejected", error: "invalid_codes" });
  const approved = responses[winner];
  const officialKey = competitors[winner];
  assert.deepEqual(await submit(200, officialData, officialKey, undefined, false), approved);
  assert.deepEqual(await lookup(officialKey), { state: "received", ...approved });
  assert.equal((await checkCode(422)).error, "invalid_codes");
  const manualPayload = { ...payload, participants: [{ ...person, specificNeeds: "a".repeat(998) + "\r\nb" }] };
  for (const [service, data] of [["delegation-registration", manualPayload], [faculty, { ...initial, edition }]]) {
    const manualKey = crypto.randomUUID();
    const init = { method: "POST", headers: { ...headers, "Idempotency-Key": manualKey } };
    const body = new FormData();
    body.set("payload", JSON.stringify({ ...data, paymentRevision: undefined }));
    body.set("receipt", new Blob([receipt]), "manual.pdf");
    const missingRevision = { method: "POST", headers: { ...headers, "Idempotency-Key": crypto.randomUUID() }, body };
    assert.deepEqual(await registration("manual-submit", 422, missingRevision, service),
      { state: "rejected", error: "invalid_submission" });
    body.set("payload", JSON.stringify(data));
    const manual = await registration("manual-submit", 201, { ...init, body }, service);
    assert.deepEqual(await registration("manual-submission-status", 200, init, service), { state: "received", ...manual });
    assert.deepEqual(await registration("manual-submit", 200, { ...init, body }, service), manual);
    assert.equal((await submit(409, data, manualKey, service)).error, "key_conflict");
  }
  const uploadKey = crypto.randomUUID();
  changeSettings("update storage.buckets set allowed_mime_types='{image/png}' where id='delegation-receipts';");
  assert.deepEqual(await submit(409, payload, uploadKey), { state: "rejected", error: "upload_failed" });
  assert.deepEqual(await lookup(uploadKey), { state: "rejected" });
  changeSettings("update storage.buckets set allowed_mime_types='{application/pdf,image/jpeg,image/png,image/webp}' where id='delegation-receipts';");

  // Fail after Storage accepted the file, during the final transaction.
  changeSettings(`
    create function public.fail_receipt() returns trigger language plpgsql as $$
    begin raise exception 'simulated mail queue failure'; end $$;
    create trigger fail_receipt before insert on mail.jobs for each row execute function public.fail_receipt();
  `);
  const interrupted = crypto.randomUUID();
  assert.deepEqual(await submit(503, initial, interrupted, faculty), { error: "unavailable" });
  assert.deepEqual(await lookup(interrupted, faculty), { state: "pending" });
  assert.deepEqual(await submit(202, initial, interrupted, faculty), { state: "pending" });
  assert.deepEqual(await submit(409, { ...initial, unitAmount: 1 }, interrupted, faculty), { error: "key_conflict" });
  changeSettings(`
    drop trigger fail_receipt on mail.jobs;
    drop function public.fail_receipt();
    do $$ declare orphan_path text; begin
      assert (select count(*)=3 from faculty.requests);
      assert (select count(*)=2 from faculty.groups);
      assert (select count(*)=4 from delegation.submissions);
      assert exists(select from delegation.submissions
        where payload#>>'{participants,0,specificNeeds}'=repeat('a',998)||chr(10)||'b');
      assert (select count(*)=5 from mail.jobs where kind='registration');
      assert (select count(*)=2 from mail.jobs where kind='faculty');
      assert (select count(*)=7 from storage.objects where bucket_id='delegation-receipts');
      select receipt_path into strict orphan_path from delegation.submission_attempts where request_key='${interrupted}';
      update storage.objects set created_at=now()-interval '2 hours' where bucket_id='delegation-receipts';
      assert not exists(select from delegation.orphaned_receipts());
      update delegation.submission_attempts set expires_at=now()-interval '1 second' where request_key='${interrupted}';
      assert (select array_agg(o.path)=array[orphan_path] from delegation.orphaned_receipts() o);
    end $$;
  `);
  assert.deepEqual(await lookup(interrupted, faculty), { state: "rejected" });
  assert.deepEqual(await submit(409, initial, interrupted, faculty), { state: "rejected", error: "submission_rejected" });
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
  changeSettings("update delegation.registration_settings set receipt_extensions='{jpeg}',max_receipt_bytes=1000000 where edition='staging-2027';");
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
  const stalePayment = { ...payload, paymentRevision: waiting.paymentRevision };
  assert.equal((await submit(409, stalePayment, crypto.randomUUID())).error, "review_changed");
  assert.equal((await submit(409, stalePayment, crypto.randomUUID(), undefined, "")).error, "review_changed");
  const waitKey = crypto.randomUUID();
  const waitlisted = await submit(201, { ...payload, waitlisted: true, amount: null,
    paymentRevision: waiting.paymentRevision }, waitKey, undefined, false);
  assert.equal(waitlisted.waitlisted, true);
  changeSettings("update delegation.editions set is_open=false; update faculty.editions set is_open=false;");
  assert.equal((await submit(409, stalePayment, crypto.randomUUID())).error, "closed");
  assert.equal((await submit(409, initial, crypto.randomUUID(), faculty)).error, "closed");
  assert.equal((await submit(409, stalePayment, crypto.randomUUID(), undefined, "")).error, "closed");
  assert.equal((await submit(409, initial, crypto.randomUUID(), faculty, "")).error, "closed");
  changeSettings("insert into delegation.modality_limits values ('staging-2027',2,false,'closed'),('staging-2027',2,true,'upcoming');");
  const manualStatus = (count, official) => registration(`manual-status?people=${count}&official=${official}`, 200, { headers });
  assert.deepEqual(await manualStatus(1, false), waiting);
  assert.equal((await manualStatus(1, true)).state, "open");
  assert.deepEqual(await manualStatus(2, false), { open: false, state: "closed" });
  assert.deepEqual(await manualStatus(2, true), { open: false, state: "upcoming" });
  const config = await finance.rpc("staging_panel_snapshot", { view_name: "configuracion" });
  assert.ifError(config.error);
  assert.deepEqual(config.data.faculty.requirements, { maxReceiptBytes: 1000000, receiptExtensions: ["jpeg"] });
  const body = new FormData();
  body.set("payload", JSON.stringify({ ...payload, waitlisted: true, amount: null, paymentRevision: undefined }));
  const manualWait = await registration("manual-submit", 201, {
    method: "POST", headers: { ...headers, "Idempotency-Key": crypto.randomUUID() }, body,
  });
  assert.equal(manualWait.waitlisted, true);
  assert.equal((await registration("status", 200)).open, false);
  assert.deepEqual(await submit(200), received);
  assert.deepEqual(await submit(200, initial, facultyKey, faculty), group);
  assert.deepEqual(await lookup(waitKey), { state: "received", ...waitlisted });
  assert.deepEqual(await lookup(expansionKey, faculty), { state: "received", ...added });
  assert.equal((await registration("fees", 200, {}, faculty)).individual, status.amount);
  changeSettings(`
    insert into delegation.rate_limits(actor,window_start,attempts)
    select distinct actor,date_trunc('minute',now())+n*interval '1 minute',60
    from delegation.rate_limits cross join generate_series(0,1) n
    on conflict(actor,window_start) do update set attempts=60;
  `);
  assert.deepEqual(await submit(429), { state: "pending" });
  assert.deepEqual(await submit(429, initial, facultyKey, faculty), { state: "pending" });
  changeSettings("delete from delegation.rate_limits;");
  assert.deepEqual(await lookup(key), { state: "received", ...received });
  assert.deepEqual(await lookup(facultyKey, faculty), { state: "received", ...group });

  // Reproduce stored fingerprints from both earlier contracts, with registration closed.
  const digest = await hash(receipt);
  const fingerprint = parts => hash(JSON.stringify(parts));
  const multiline = { ...payload, participants: [{ ...person, specificNeeds: "Uno\r\nDos" }] };
  const previous = validateSubmission(multiline).data;
  previous.participants[0].specificNeeds = multiline.participants[0].specificNeeds;
  changeSettings(`
    update delegation.submissions set fingerprint='${await fingerprint([previous, [], { extension: "pdf", digest }])}'
        where idempotency_key='${key}';
  `);
  assert.deepEqual(await submit(200, multiline), received);
  changeSettings(`
    update delegation.submissions set fingerprint='${await fingerprint([validateSubmission(payload).data, [], digest])}'
        where idempotency_key='${key}';
    update faculty.requests set fingerprint='${await fingerprint([validateFaculty(initial).data, digest])}'
        where idempotency_key='${facultyKey}';
  `);
  assert.deepEqual(await submit(200), received);
  assert.deepEqual(await submit(200, initial, facultyKey, faculty), group);

  const oldPerson = { firstName: "Ana", lastName: "Prueba", birthDate: "2005-05-25", email: person.email,
    phone: person.phone, school: "Escuela", level: person.level, experience: "1–2", emergencyName: "Prueba",
    emergencyRelation: "Madre", emergencyPhone: person.emergencyPhone, accessibility: "NA", allergies: "NA", medical: "NA" };
  const oldData = { participants: [oldPerson], preferences, responsible: 0, startsOn: status.startsOn,
    waitlisted: false, amount: status.amount, rulesVersion: "v1", privacyVersion: "v1", consentVersion: "v1",
    rules: true, privacy: true, accuracy: true, medicalConsent: true, guardian: false };
  const oldRequest = { ...oldData, codes: [] };
  const oldOfficial = { ...oldData, participants: [oldPerson, oldPerson], amount: null };
  const oldFaculty = { edition, unitAmount: initial.unitAmount, privacy: true, privacyVersion: "v1",
    roster: ["Uno", "Dos", "Tres", "Cuatro"], kind: "initial", contact: initial.contact };
  const oldExpansion = { edition, unitAmount: expansion.unitAmount, privacy: true, privacyVersion: "v1",
    roster: ["Cinco"], kind: "expansion", folio: group.folio };
  changeSettings(`
    update delegation.submissions set fingerprint='${await fingerprint([oldData, [], digest])}' where idempotency_key='${key}';
    update delegation.submissions set fingerprint='${await fingerprint([oldOfficial, await Promise.all(codes.map(hash)), null])}'
        where idempotency_key='${officialKey}';
    update faculty.requests set fingerprint='${await fingerprint([oldFaculty, digest])}' where idempotency_key='${facultyKey}';
    update faculty.requests set fingerprint='${await fingerprint([oldExpansion, digest])}' where idempotency_key='${expansionKey}';
  `);
  assert.deepEqual(await submit(200, oldRequest), received);
  assert.deepEqual(await submit(200, { ...oldOfficial, codes }, officialKey, undefined, false), approved);
  assert.deepEqual(await submit(200, oldFaculty, facultyKey, faculty), group);
  assert.deepEqual(await submit(200, { ...oldExpansion, folio: group.folio.toUpperCase() }, expansionKey, faculty), added);
  const conflict = { error: "key_conflict" };
  assert.deepEqual(await submit(409, { ...oldRequest, participants: [{ ...oldPerson, firstName: "Otra" }] }), conflict);
  assert.deepEqual(await submit(409, { ...oldOfficial, codes: codes.toReversed() }, officialKey, undefined, false), conflict);
  assert.deepEqual(await submit(409, { ...oldFaculty, roster: oldFaculty.roster.toReversed() }, facultyKey, faculty), conflict);
  const altered = new FormData();
  altered.set("payload", JSON.stringify(oldRequest));
  altered.set("receipt", new Blob([receipt + "\n"]), "ficticio.pdf");
  assert.deepEqual(await registration("submit", 409, { method: "POST", headers: { "Idempotency-Key": key }, body: altered }), conflict);
  for (const [service, data] of [["delegation-registration", oldRequest], [faculty, oldFaculty]]) {
    const freshKey = crypto.randomUUID();
    assert.equal((await submit(422, data, freshKey, service)).state, "rejected");
    assert.deepEqual(await lookup(freshKey, service), { state: "rejected" });
  }
  // Change only the privacy notice after each form has loaded.
  changeSettings(`update delegation.editions set is_open=true;
    update faculty.editions set is_open=true;
    update delegation.registration_settings set receipt_extensions='{pdf}' where edition='staging-2027';`);
  const beforeNotice = await registration("status?people=1&official=false", 200);
  assert.equal(beforeNotice.state, "waitlist");
  const waitingRequest = { ...payload, waitlisted: true, amount: null, paymentRevision: undefined,
    consentVersion: beforeNotice.consentVersion };
  changeSettings("update delegation.editions set privacy_url='/aviso-nuevo/';");
  assert.equal((await submit(409, waitingRequest, crypto.randomUUID(), undefined, false)).error, "review_changed");
  const afterNotice = await registration("status?people=1&official=false", 200);
  assert.notEqual(afterNotice.consentVersion, beforeNotice.consentVersion);
  const waitingKey = crypto.randomUUID();
  await submit(201, { ...waitingRequest, consentVersion: afterNotice.consentVersion }, waitingKey, undefined, false);

  const beforeFaculty = await registration("status", 200, {}, faculty);
  const facultyRequest = { ...initial, paymentRevision: beforeFaculty.paymentRevision };
  changeSettings("update faculty.editions set privacy_url='/aviso-faculty/';");
  const review = await submit(409, facultyRequest, crypto.randomUUID(), faculty);
  assert.equal(review.error, "review_changed");
  assert.equal(review.status.privacyUrl, "/aviso-faculty/");
  assert.notEqual(review.status.paymentRevision, beforeFaculty.paymentRevision);
  const noticeFacultyKey = crypto.randomUUID();
  const acceptedFaculty = { ...facultyRequest, paymentRevision: review.status.paymentRevision };
  await submit(201, acceptedFaculty, noticeFacultyKey, faculty);

  // Replacing a notice in place must not rewrite the consent accepted on earlier submissions.
  changeSettings(`update delegation.editions set consent_version='general-2';
    do $$ begin
      assert exists (select from delegation.submissions where idempotency_key='${waitingKey}'
        and consent_version='general-1' and payload->>'consentVersion'='${afterNotice.consentVersion}');
      assert exists (select from faculty.requests where idempotency_key='${noticeFacultyKey}' and consent_version='general-1');
    end $$;`);
  const revised = await submit(409, acceptedFaculty, crypto.randomUUID(), faculty);
  assert.equal(revised.error, "review_changed");
  assert.equal(revised.status.privacyUrl, review.status.privacyUrl);
  assert.notEqual(revised.status.paymentRevision, acceptedFaculty.paymentRevision);
  await submit(201, { ...acceptedFaculty, paymentRevision: revised.status.paymentRevision }, crypto.randomUUID(), faculty);

  // A direct write can still be uncommitted when the panel reads its revision.
  const editor = crypto.randomUUID();
  changeSettings(`insert into auth.users(id,raw_app_meta_data,is_anonymous) values ('${editor}','{"panel_role":"technology"}',false);
    delete from delegation.modality_limits where edition='${edition}';`);
  async function checkStaleSave(write, setting, input) {
    await runWhileLocked(`${write} returning 'locked'`, `do $$
      declare revision text;
      begin
        perform set_config('request.jwt.claim.sub','${editor}',true);
        revision := public.staging_registration_settings()->>'revision';
        begin
          perform public.staging_save_settings('${setting}','${JSON.stringify(input)}',revision);
          assert false, 'Se sobrescribió una configuración más reciente';
        exception when raise_exception then assert sqlerrm='stale_settings'; end;
        assert revision <> public.staging_registration_settings()->>'revision';
      end $$;`);
  }
  const paymentInput = { finance_email: "finance@example.test", clabe: "", payment_instructions: "Nuevas instrucciones", instructions: "Grupo" };
  const automatic = { independent1: "auto", independent2: "auto", official1: "auto", official2: "auto" };
  await checkStaleSave(`update delegation.registration_settings set clabe='012345678901234567' where edition='${edition}'`,
    "payment", paymentInput);
  await checkStaleSave(`insert into delegation.modality_limits values ('${edition}',1,false,'closed')`, "modalities", automatic);
  await checkStaleSave(`update delegation.modality_limits set state='waitlist' where edition='${edition}'`, "modalities", automatic);
  changeSettings(`delete from delegation.registration_settings where edition='${edition}';`);
  await checkStaleSave(`insert into delegation.registration_settings(edition,public_name,clabe)
    values ('${edition}','${edition}','012345678901234567')`, "payment", paymentInput);
  console.log("Ambos registros, consultas de folio, códigos oficiales, espera, avisos de privacidad y comprobante privado verificados por HTTP.");
} finally {
  supabase("stop", "--no-backup");
  assert.equal(dirname(resolve(workdir)), tempDirectory);
  rmSync(workdir, { recursive: true });
}
