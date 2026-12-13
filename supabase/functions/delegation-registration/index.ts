import { hash, readBody, storageRequest } from "../_shared/intake.ts";
import postgres from "npm:postgres@3.4.7";
import { isRecord, isUuid, receiptType, validCode, validateSubmission } from "./validation.ts";

const env = (name: string) => Deno.env.get(name) ?? "";
const sql = postgres(env("DELEGATION_DATABASE_URL"), { max: 2, prepare: false, connect_timeout: 10 });
const edition = env("DELEGATION_EDITION");
const origin = env("DELEGATION_ORIGIN");
const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, idempotency-key", "Cache-Control": "no-store", Vary: "Origin" };
const response = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });
Deno.serve(async request => {
  if (!origin || !edition || !env("DELEGATION_DATABASE_URL")) return response({ error: "unavailable" }, 503);
  if (request.headers.has("origin") && request.headers.get("origin") !== origin) return response({ error: "origin" }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const url = new URL(request.url);
  const operation = url.pathname.split("/").filter(Boolean).at(-1);
  try {
    const manual = operation === "manual-status" || operation === "manual-submit";
    let operatorId: string | null = null;
    if (manual) {
      const staging = "https://thospiqlsgtsxzkbpkux.supabase.co";
      if (edition !== "staging-2027" || env("SUPABASE_URL") !== staging) return response({ error: "not_found" }, 404);
      const bearer = request.headers.get("authorization") ?? "";
      if (!/^Bearer \S+$/.test(bearer)) return response({ error: "unauthorized" }, 401);
      const verified = await fetch(staging + "/auth/v1/user", {
        headers: { apikey: env("SUPABASE_ANON_KEY"), authorization: bearer }, signal: AbortSignal.timeout(8000),
      });
      if (!verified.ok) return response({ error: "unauthorized" }, 401);
      const user = await verified.json();
      if (!isUuid(user.id) || user.is_anonymous || user.app_metadata?.panel_role !== "finance" ||
          user.app_metadata?.staging_operator !== true) return response({ error: "unauthorized" }, 403);
      operatorId = user.id;
    }
    if (request.method === "GET" && operation === "manual-status") {
      const people = url.searchParams.get("people") === "2" ? 2 : 1;
      const [row] = await sql`select delegation.staging_manual_status(${operatorId}, ${people}) as result`;
      return response(row.result);
    }
    if (request.method === "GET" && operation === "status") {
      const people = url.searchParams.get("people") === "2" ? 2 : 1;
      const [row] = await sql`select delegation.snapshot(${edition}, ${people}) as result`;
      return response(row.result?.open ? row.result : { open: false });
    }
    if (request.method !== "POST" || !["code", "submit", "manual-submit"].includes(operation ?? "")) {
      return response({ error: "not_found" }, 404);
    }
    const client = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
    const actor = await hash(edition + "/" + operation + "/" + client);
    const [limit] = await sql`select delegation.rate_limit(${actor}) as allowed`;
    if (!limit.allowed) return response({ error: "rate_limited" }, 429);
    const body = await readBody(request, operation === "code" ? 2048 : 10_070_000);
    if (!body) return response({ error: "too_large" }, 413);

    if (operation === "code") {
      const data: unknown = JSON.parse(await body.text());
      if (!isRecord(data) || !validCode(data.code)) return response({ error: "invalid_codes" }, 422);
      const [row] = await sql`select delegation.code_name(${edition}, ${await hash(data.code)}) as name`;
      return row.name ? response({ name: row.name }) : response({ error: "invalid_codes" }, 422);
    }

    const key = request.headers.get("idempotency-key");
    if (!isUuid(key)) return response({ error: "invalid_submission" }, 422);
    const contentType = request.headers.get("content-type");
    if (!contentType?.startsWith("multipart/form-data;")) return response({ error: "invalid_submission" }, 422);
    const form = await new Response(body, { headers: { "content-type": contentType } }).formData();
    const payload = form.get("payload");
    if (typeof payload !== "string") return response({ error: "invalid_submission" }, 422);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City",
      year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const valid = validateSubmission(JSON.parse(payload), today);
    if (!valid.data || !valid.codes) return response(valid, 422);
    const digests = await Promise.all(valid.codes.map(hash));
    const file = form.get("receipt");
    let upload: Blob | undefined;
    let fileHash: string | null = null;
    if (file !== null) {
      if (!(file instanceof File) || file.size > 10_000_000) return response({ error: "invalid_receipt" }, 422);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = receiptType(bytes);
      if (!type) return response({ error: "invalid_receipt" }, 422);
      upload = new Blob([bytes], { type });
      fileHash = await hash(bytes);
    }
    const fingerprint = await hash(JSON.stringify([valid.data, digests, fileHash]));
    const submission = {
      ...valid.data,
      participants: valid.data.participants.map(({ experience, ...person }) => person),
    };
    const path = upload ? crypto.randomUUID() : null;
    if (path && upload && !(await storageRequest(path, "POST", upload)).ok) {
      return response({ error: "unavailable" }, 503);
    }
    const [row] = operatorId
      ? await sql`select delegation.staging_manual_submit(${operatorId}, ${key}, ${fingerprint}, ${path},
        ${sql.json(submission)}::jsonb, ${sql.array(digests, 25)}::text[]) as result`
      : await sql`select delegation.submit(${edition}, ${key}, ${fingerprint}, ${path},
      ${sql.json(submission)}::jsonb, ${sql.array(digests, 25)}::text[]) as result`;
    const result = row.result;
    if (path && (result.error || result.replay)) {
      await storageRequest(path, "DELETE").catch(() => {});
    }
    if (result.error) return response(result, result.error === "invalid_codes" ? 422 : 409);
    return response({ folio: result.folio, waitlisted: result.waitlisted }, result.replay ? 200 : 201);
  } catch (error) {
    return error instanceof SyntaxError || error instanceof TypeError && /form/i.test(error.message)
      ? response({ error: "invalid_submission" }, 422)
      : response({ error: "unavailable" }, 503);
  }
});
