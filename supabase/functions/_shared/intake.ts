import { isRecord, isUuid, maxReceipt, receiptType } from "./validation.ts";

export async function manualOperator(request: Request) {
  const origin = Deno.env.get("SUPABASE_URL");
  if (!origin) return { error: "unavailable", status: 503 } as const;
  const authorization = request.headers.get("authorization") ?? "";
  const unauthorized = { error: "unauthorized", status: 401 } as const;
  if (!/^Bearer \S+$/.test(authorization)) return unauthorized;
  const auth = await fetch(origin + "/auth/v1/user", {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", authorization },
    signal: AbortSignal.timeout(8000),
  });
  if (!auth.ok) return unauthorized;
  const user: unknown = await auth.json();
  if (!isRecord(user) || !isUuid(user.id) || user.is_anonymous || !isRecord(user.app_metadata) ||
      typeof user.app_metadata.panel_role !== "string" ||
      !["technology", "secretary_general", "finance", "consultants"].includes(user.app_metadata.panel_role)) {
    return { error: "unauthorized", status: 403 } as const;
  }
  return { id: user.id } as const;
}

export function receiptExtension(file: File) {
  return /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
}

export async function readReceipt(file: FormDataEntryValue | null,
  requirements: { maxReceiptBytes: number; receiptExtensions: string[] }, input?: Uint8Array<ArrayBuffer> | null) {
  if (!(file instanceof File) || file.size > maxReceipt || file.size > requirements.maxReceiptBytes) return null;
  const extension = receiptExtension(file);
  if (!extension || !requirements.receiptExtensions.includes(extension)) return null;
  const bytes = input ?? new Uint8Array(await file.arrayBuffer());
  const type = receiptType(bytes);
  const expected = extension === "pdf" ? "application/pdf" : "image/" + (extension === "jpg" ? "jpeg" : extension);
  if (type !== expected) return null;
  return new Blob([bytes], { type });
}

export const hash = async (value: string | Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
    typeof value === "string" ? new TextEncoder().encode(value) : value)),
  byte => byte.toString(16).padStart(2, "0")).join("");

export async function readBody(request: Request, max: number) {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const reader = request.body?.getReader();
  let size = 0;
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  }
  return new Blob(chunks);
}

export function storageRequest(path: string, method: string, body?: Blob) {
  const storage = Deno.env.get("SUPABASE_URL") + "/storage/v1/object/delegation-receipts/";
  const storageKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return fetch(storage + path, { method, body, signal: AbortSignal.timeout(20_000),
    headers: { authorization: "Bearer " + storageKey, apikey: storageKey,
      ...(body ? { "content-type": body.type } : {}) } });
}
