import { submission } from "../_shared/submission.ts";
import { hash, manualOperator, readBody } from "../_shared/intake.ts";
import postgres from "npm:postgres@3.4.7";
import { isRecord, validCode } from "./validation.ts";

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
    const manual = operation === "manual-submission-status" || operation === "manual-status" || operation === "manual-submit";
    let operatorId: string | null = null;
    if (manual) {
      const operator = await manualOperator(request);
      if (operator.error) return response({ error: operator.error }, operator.status);
      operatorId = operator.id;
    }
    if (request.method === "GET" && operation === "manual-status") {
      const people = url.searchParams.get("people") === "2" ? 2 : 1;
      const [row] = await sql`select delegation.staging_manual_status(${operatorId}, ${people}) as result`;
      return response(row.result);
    }
    if (request.method === "GET" && operation === "status") {
      const people = url.searchParams.get("people");
      const official = url.searchParams.get("official") ?? "false";
      if ((people === null && url.searchParams.has("official")) ||
          (people !== null && !["1", "2"].includes(people)) || !["true", "false"].includes(official)) {
        return response({ error: "invalid_modality" }, 400);
      }
      const [row] = await sql`select delegation.status(${edition}, ${people}, ${official === "true"}) as result`;
      return response(row.result);
    }
    if (request.method !== "POST" || !["code", "manual-submission-status", "submission-status", "submit", "manual-submit"].includes(operation ?? "")) {
      return response({ error: "not_found" }, 404);
    }
    const client = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
    const actor = await hash(edition + "/" + operation + "/" + client);
    const [limit] = await sql`select delegation.rate_limit(${actor}) as allowed`;
    if (!limit.allowed) return response(operation === "submit" || operation === "manual-submit"
      ? { state: "pending" } : { error: "rate_limited" }, 429);
    if (operation === "code") {
      const body = await readBody(request, 2048);
      if (!body) return response({ error: "too_large" }, 413);
      const data: unknown = JSON.parse(await body.text());
      if (!isRecord(data) || !validCode(data.code)) return response({ error: "invalid_codes" }, 422);
      const [row] = await sql`select delegation.code_details(${edition}, ${await hash(data.code)}) as result`;
      return row.result ? response(row.result) : response({ error: "invalid_codes" }, 422);
    }

    return await submission(sql, "delegation", edition, operatorId, request,
      operation === "submission-status" || operation === "manual-submission-status", response);
  } catch (error) {
    return error instanceof SyntaxError ? response({ error: "invalid_submission" }, 422)
      : response({ error: "unavailable" }, 503);
  }
});
