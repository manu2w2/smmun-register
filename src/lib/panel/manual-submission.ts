// A restored page can be older than the unresolved submission in this tab.
export function reserveManualSubmission(storage: Storage, name: string, reference: string) {
  const existing = storage.getItem(name);
  if (existing) return existing;
  storage.setItem(name, reference);
  if (storage.getItem(name) !== reference) throw new Error("storage_unavailable");
  return null;
}

export function manualOutcome(status: number, data: unknown, lookup: boolean, faculty: boolean) {
  if (!data || typeof data !== "object") return "pending";
  const state = "state" in data ? data.state : undefined;
  const error = "error" in data ? data.error : undefined;
  if (status === 409 && error === "key_conflict") return "conflict";
  if (state === "rejected" && !("folio" in data)) {
    if (lookup) return status === 200 && !error ? "rejected" : "pending";
    if (status >= 400 && status < 500 && status !== 429 && typeof error === "string" && error.trim()
        && error !== "key_conflict" && error !== "rate_limited") return "rejected";
  }
  if (error || !("folio" in data) || typeof data.folio !== "string" || !data.folio.trim()
      || (!faculty && !("waitlisted" in data && typeof data.waitlisted === "boolean"))) return "pending";
  if (lookup) return status === 200 && state === "received" ? "received" : "pending";
  return (status === 200 || status === 201) && !state ? "received" : "pending";
}
