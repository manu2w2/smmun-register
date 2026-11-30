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
