import postgres from "npm:postgres@3.4.7";
import { hash, manualOperator, readBody, readReceipt, storageRequest } from "../_shared/intake.ts";
import { isUuid, maxReceipt } from "../_shared/validation.ts";
import { validateFaculty } from "./validation.ts";

const database = Deno.env.get("FACULTY_DATABASE_URL");
const edition = Deno.env.get("FACULTY_EDITION") ?? "";
const origin = Deno.env.get("FACULTY_ORIGIN") ?? "";
const sql = database ? postgres(database, { max: 2, prepare: false, connect_timeout: 10 }) : null;
const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, idempotency-key", "Cache-Control": "no-store", Vary: "Origin" };
const response = (data: unknown, status = 200) => Response.json(data, { status, headers });

Deno.serve(async request => {
  if (!sql || !edition || !origin) return response({ error: "unavailable" }, 503);
  if (request.headers.has("origin") && request.headers.get("origin") !== origin) return response({ error: "origin" }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const operation = new URL(request.url).pathname.split("/").filter(Boolean).at(-1);
  try {
    if (request.method === "GET" && operation === "status") {
      const [row] = await sql`select faculty.status(${edition}) as status`;
      return response(row.status);
    }
    if (request.method === "GET" && operation === "fees") {
      const [row] = await sql`select faculty.fees(${edition}) as fees`;
      return response(row.fees);
    }
    const manual = operation === "manual-submit";
    let operatorId: string | null = null;
    if (manual) {
      const operator = await manualOperator(request);
      if (operator.error) return response({ error: operator.error }, operator.status);
      operatorId = operator.id;
    }
    if (request.method !== "POST" || (!manual && operation !== "submit" && operation !== "submission-status")) {
      return response({ error: "not_found" }, 404);
    }
    const key = request.headers.get("idempotency-key");
    if (!isUuid(key)) return response({ error: "invalid_submission" }, 422);
    const client = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
    const actor = await hash("faculty/" + edition + "/" + operation + "/" + client);
    const [limit] = await sql`select delegation.rate_limit(${actor}) as allowed`;
    if (!limit.allowed) return response({ error: "rate_limited" }, 429);
    if (operation === "submission-status") {
      const [row] = await sql`select faculty.submission_status(${key}) as result`;
      return response(row.result);
    }
    const type = request.headers.get("content-type") ?? "";
    if (!type.startsWith("multipart/form-data;")) return response({ error: "invalid_submission" }, 422);
    const body = await readBody(request, maxReceipt + 1_000_000);
    if (!body) return response({ error: "too_large" }, 413);
    const form = await new Response(body, { headers: { "content-type": type } }).formData();
    const raw = form.get("payload");
    const valid = typeof raw === "string" ? validateFaculty(JSON.parse(raw), manual) : { error: "invalid_submission" };
    if (!valid.data) return response(valid, 422);
    const [policy] = await sql`select delegation.settings(${edition})->'requirements' as requirements`;
    const receipt = await readReceipt(form.get("receipt"), policy.requirements);
    if (!receipt) {
      if (!manual && valid.data.paymentRevision) {
        const [row] = await sql`select faculty.status(${edition}) as status`;
        if (!row.status.open) return response({ error: "closed" }, 409);
        if (row.status.paymentRevision !== valid.data.paymentRevision) {
          return response({ error: "review_changed", status: row.status }, 409);
        }
      }
      return response({ error: "invalid_receipt" }, 422);
    }
    const signature = await hash(JSON.stringify([valid.data, receipt.digest]));
    const path = "faculty/" + crypto.randomUUID();
    if (!(await storageRequest(path, "POST", receipt.upload)).ok) {
      return response({ error: "unavailable" }, 503);
    }
    const [row] = manual
      ? await sql`select faculty.staging_manual_submit(${operatorId}, ${key}, ${signature}, ${path}, ${sql.json(valid.data)}::jsonb) as result`
      : await sql`select faculty.submit(${edition}, ${key}, ${signature}, ${path},
      ${sql.json(valid.data)}::jsonb) as result`;
    const result = row.result;
    if (result.error || result.replay) await storageRequest(path, "DELETE").catch(() => {});
    if (result.error) return response(result, result.error === "invalid_folio" ? 422 : 409);
    return response({ folio: result.folio, receivedOn: result.receivedOn }, result.replay ? 200 : 201);
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof TypeError && /form/i.test(error.message))) {
      return response({ error: "invalid_submission" }, 422);
    }
    return response({ error: "unavailable" }, 503);
  }
});
