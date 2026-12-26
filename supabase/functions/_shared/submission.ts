import type postgres from "npm:postgres@3.4.7";
import { hash, readBody, readReceipt, receiptExtension, storageRequest } from "./intake.ts";
import { isUuid, maxReceipt } from "./validation.ts";
import { validateSubmission } from "../delegation-registration/validation.ts";
import { validateFaculty } from "../faculty-registration/validation.ts";

const meridaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Merida", year: "numeric", month: "2-digit", day: "2-digit"
});

async function receiptFingerprint(file: File, bytes?: Uint8Array<ArrayBuffer>) {
  return { extension: receiptExtension(file), digest: await hash(bytes ?? new Uint8Array(await file.arrayBuffer())) };
}

export async function parseSubmission(request: Request, faculty: boolean, manual: boolean) {
  const contentType = request.headers.get("content-type");
  const body = await readBody(request, maxReceipt + (faculty ? 1_000_000 : 70_000));
  // The reader stops at the limit. A fresh nonce prevents replaying an unverified partial body.
  if (!body) return { failure: { error: "too_large" }, signature: await hash(crypto.randomUUID()) };

  let form: FormData | undefined;
  let payload: unknown;
  const reject = async (failure: { error: string }) => {
    // Multipart boundaries change on retry. Only use the raw body if the parts cannot be read.
    const content = form ? await Promise.all(Array.from(form, async ([name, value]) =>
      [name, typeof value === "string" ? value : await receiptFingerprint(value)]))
      : await hash(new Uint8Array(await body.arrayBuffer()));
    return { failure, signature: await hash(JSON.stringify(["invalid", content])) };
  };
  if (!contentType?.startsWith("multipart/form-data;")) return reject({ error: "invalid_submission" });
  try {
    form = await new Response(body, { headers: { "content-type": contentType } }).formData();
    const raw = form.get("payload");
    if (typeof raw !== "string") return reject({ error: "invalid_submission" });
    payload = JSON.parse(raw);
  } catch {
    return reject({ error: "invalid_submission" });
  }
  const valid = faculty ? validateFaculty(payload, manual) : validateSubmission(payload);
  if (!valid.data) return reject(valid);
  const digests = "codes" in valid ? await Promise.all(valid.codes.map(hash)) : [];
  const file = form.get("receipt");
  if (file !== null && !(file instanceof File)) return reject({ error: "invalid_receipt" });
  const bytes = file ? new Uint8Array(await file.arrayBuffer()) : null;
  const receipt = file && bytes ? await receiptFingerprint(file, bytes) : null;
  const signature = await hash(JSON.stringify(faculty ? [valid.data, receipt] : [valid.data, digests, receipt]));

  // Eligibility can change after midnight, but the same request must keep its signature.
  if ("participants" in valid.data) {
    const parts = meridaDate.formatToParts(new Date());
    const { year, month, day } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const today = `${year}-${month}-${day}`;
    const index = valid.data.participants.findIndex(person => person.birthDate > today);
    if (index >= 0) return { signature, failure: { error: "ineligible", field: "birthDate", index } };
  }
  return { data: valid.data, digests, file, bytes, signature };
}

export async function submission(sql: postgres.Sql, api: "faculty" | "delegation", edition: string,
  operator: string | null, request: Request, lookup: boolean, response: (data: unknown, status?: number) => Response) {
  const key = request.headers.get("idempotency-key");
  if (!isUuid(key)) return response({ error: "invalid_submission" }, 422);
  if (lookup && !operator) {
    const [row] = await sql`select ${sql(api)}.submission_status(${key}) as result`;
    return response(row.result, row.result.error ? 409 : 200);
  }
  const input = lookup ? null : await parseSubmission(request, api === "faculty", !!operator);
  const [row] = await sql`select ${sql(api)}.reserve_submission(${key},${lookup ? null : edition},${operator},
    ${input?.signature ?? null},${!!input?.file},${input?.failure ? sql.json(input.failure) : null}::jsonb) as result`;
  const claim = row.result;
  if (lookup) return response(claim, claim.error ? 409 : 200);
  if (claim.state === "received") {
    const { state: _, ...confirmation } = claim;
    return response(confirmation);
  }

  const reply = (result: postgres.Row) => {
    if (result.state === "pending") return response(result, 202);
    if (!result.error) return response(result, 201);
    const validation = ["invalid_receipt", "invalid_codes", "invalid_folio", "invalid_contact", "invalid_roster",
      "invalid_field", "invalid_submission"];
    return response(result, result.error === "too_large" ? 413 : validation.includes(result.error) ? 422 : 409);
  };
  if (!input?.data || !claim.ticket) return reply(claim);

  let failure = null;
  if (input.file || api === "faculty") {
    const upload = await readReceipt(input.file, claim.requirements, input.bytes);
    if (!upload) failure = "invalid_receipt";
    else if (!(await storageRequest(claim.path, "POST", upload)).ok) failure = "upload_failed";
  }
  const [finished] = await sql`select ${sql(api)}.finish_submission(${key},${claim.ticket},
    ${sql.json(input.data)}::jsonb,${sql.array(input.digests, 25)}::text[],${failure}) as result`;
  // A lost commit response may refer to an accepted receipt. Only delete on a known rejection.
  if (claim.path && !failure && finished.result.state === "rejected") {
    await storageRequest(claim.path, "DELETE").catch(() => {});
  }
  return reply(finished.result);
}
