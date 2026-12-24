import type { SupabaseClient } from "@supabase/supabase-js";
import { fields } from "../../../supabase/functions/delegation-registration/validation.ts";
import { PANEL_SUPABASE_URL } from "$app/env/private";
import { panelEdition } from "./panel-auth";

export async function panelFunction(supabase: SupabaseClient, path: string, init?: RequestInit) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return fetch(new URL("/functions/v1/" + path, PANEL_SUPABASE_URL), {
    ...init, headers: { ...init?.headers, authorization: "Bearer " + data.session.access_token },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
  });
}

export function manualPayload(form: FormData) {
  const count = form.get("count") === "2" ? 2 : 1;
  const participants = Array.from({ length: count }, (_, i) => Object.fromEntries(
    [...Object.keys(fields), "otherLevel", "specificNeeds"].map(field => [field, form.get(field + i)]),
  ));
  const codes = Array.from({ length: count }, (_, i) => form.get("code" + i)).filter(Boolean);
  const preferences = form.getAll("committee").map((committee, i) => ({
    committee,
    ids: form.getAll("option" + i).filter(Boolean),
  })).filter(choice => choice.committee);
  return { participants, codes, preferences, edition: form.get("edition"),
    startsOn: form.get("startsOn"), waitlisted: form.get("waitlisted") === "true",
    amount: form.get("amount") ? Number(form.get("amount")) : null,
    rulesVersion: form.get("rulesVersion"), paymentRevision: form.get("paymentRevision"), consentVersion: form.get("consentVersion"),
    consent: form.has("consent"),
  };
}

export function officialGroupPayload(form: FormData) {
  const lastNames = form.getAll("memberLastName");
  return {
    kind: "initial", edition: panelEdition(),
    unitAmount: Number(form.get("unitAmount")), consent: form.has("consent"),
    contact: Object.fromEntries(["institution", "position", "firstName", "lastName", "email", "phone"]
      .map(key => [key, form.get(key)])),
    roster: form.getAll("memberFirstName").map((firstName, i) => ({ firstName, lastName: lastNames[i] })),
  };
}
