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
      insert into faculty.editions (edition, is_open, unit_amount, instructions, privacy_url, privacy_version)
      values ('${edition}', true, 12500, 'Prueba', 'https://example.invalid/privacidad', 'v1');
      insert into delegation.editions (edition, is_open, starts_on, individual_amount, pair_amount,
        payment_instructions, finance_email, rules_url, privacy_url, rules_version, privacy_version,
        consent_version, medical_consent, guardian_consent) values
      ('${edition}', true, '2027-05-25', 30000, 60000, 'Pago ficticio',
       'finanzas@example.invalid', 'https://example.invalid/reglamento', 'https://example.invalid/privacidad',
       'v1', 'v1', 'v1', 'Consentimiento ficticio', 'Autorización ficticia');
      insert into catalog.representations
          (edition, committee, representation_name, representation_type, allows_co_delegation)
      select '${edition}', 'Comité ' || committee, 'País ' || country, 'país', true
      from generate_series(1,3) committee cross join generate_series(1,3) country;
    `,
    stdio: ["pipe", "ignore", "inherit"],
  });

  async function registration(path, expected, init = {}, service = "delegation-registration") {
    const response = await fetch(`${url}/functions/v1/${service}/${path}`, {
      ...init, headers: { ...init.headers, origin }, signal: AbortSignal.timeout(45_000),
    });
    const result = await response.json();
    assert.equal(response.status, expected, `${service}/${path}: ${result.error ?? "estado inesperado"}`);
    return result;
  }

  const status = await registration("status", 200);
  assert.equal(status.open, true);
  assert.equal(status.hasCapacity, true);
  const preferences = Object.entries(Object.groupBy(status.options, option => option.committee))
    .map(([committee, options]) => ({ committee, ids: options.map(option => option.id) }));
  assert.equal(preferences.length, 3);
  const person = Object.assign(Object.fromEntries(Object.keys(fields).map(key => [key, "Ficticio"])), {
    birthDate: "2005-05-01", email: "registro@example.invalid", phone: "9991234567", emergencyPhone: "9997654321",
    level: "Universidad/licenciatura",
  });
  const payload = { participants: [person], preferences, codes: [], responsible: 0,
    startsOn: status.startsOn, waitlisted: false, amount: status.amount, rulesVersion: status.rulesVersion,
    privacyVersion: status.privacyVersion, consentVersion: status.consentVersion,
    rules: true, privacy: true, accuracy: true, medicalConsent: true, guardian: true };
  const receipt = "%PDF-1.5\nComprobante ficticio de la prueba HTTP\n%%EOF\n";
  const key = crypto.randomUUID();
  const submit = (expected, data = payload, requestKey = key, service) => {
    const body = new FormData();
    body.set("payload", JSON.stringify(data));
    body.set("receipt", new Blob([receipt], { type: "application/pdf" }), "ficticio.pdf");
    return registration("submit", expected, { method: "POST", headers: { "Idempotency-Key": requestKey }, body }, service);
  };
  const received = await submit(201);
  assert.match(received.folio, /^[\da-f-]{36}$/i);
  assert.equal(received.waitlisted, false);
  assert.deepEqual(await submit(200), received);

  const pair = await registration("status?people=2", 200);
  const joint = await submit(201, { ...payload, amount: pair.amount,
    participants: [person, { ...person, email: "pareja@example.invalid" }], responsible: 1 }, crypto.randomUUID());
  assert.match(joint.folio, /^[\da-f-]{36}$/i);
  assert.notEqual(joint.folio, received.folio);
  assert.equal((await registration("code", 422, { method: "POST", body: JSON.stringify({ code: "corto" }) })).error, "invalid_codes");
  const faculty = "faculty-registration";
  const { open, unitAmount, privacyVersion } = await registration("status", 200, {}, faculty);
  assert.equal(open, true);
  const base = { edition, unitAmount, privacyVersion, privacy: true };
  const initial = { ...base, kind: "initial", roster: ["Uno", "Dos", "Tres", "Cuatro"],
    contact: { firstName: "Prueba", lastName: "Ficticia", email: "faculty@example.invalid",
      phone: "9991234567", institution: "Escuela", position: "Docente" } };
  const facultyKey = crypto.randomUUID();
  const group = await submit(201, initial, facultyKey, faculty);
  assert.match(group.folio, /^[\da-f-]{36}$/i);
  assert.deepEqual(await submit(200, initial, facultyKey, faculty), group);
  const expansion = { ...base, kind: "expansion", folio: group.folio, roster: ["Cinco"] };
  assert.equal((await submit(201, expansion, crypto.randomUUID(), faculty)).folio, group.folio);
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
  for (const [view_name, folios] of [["registros", [received.folio, joint.folio]], ["delegaciones", [group.folio]]]) {
    const { data, error } = await finance.rpc("staging_panel_snapshot", { view_name });
    assert.ifError(error);
    assert.deepEqual(data.map(row => row.folio).sort(), folios.sort());
  }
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
  console.log("Ambos registros, reintentos, expedientes y comprobante privado verificados por HTTP.");
} finally {
  supabase("stop", "--no-backup");
  assert.equal(dirname(resolve(workdir)), tempDirectory);
  rmSync(workdir, { recursive: true });
}
