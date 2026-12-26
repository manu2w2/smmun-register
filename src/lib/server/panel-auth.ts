import { PANEL_DELEGATION_EDITION, PANEL_SUPABASE_URL, PANEL_SUPABASE_PUBLISHABLE_KEY } from "$app/env/private";
import { createServerClient } from "@supabase/ssr";
import { createClient, type User } from "@supabase/supabase-js";
import { error, redirect, type RequestEvent } from "@sveltejs/kit";
import type { Role } from "../panel/navigation";

export const staffRoles = {
  technology: "Tecnología",
  secretary_general: "Secretaría General",
  finance: "Finanzas",
  consultants: "Consultorías",
} as const satisfies Record<string, Role>;

export function staffRole(user: User | null | undefined): Role | undefined {
  const role = user?.app_metadata.panel_role;
  if (user?.is_anonymous || typeof role !== "string" || !Object.hasOwn(staffRoles, role)) return;
  return staffRoles[role as keyof typeof staffRoles];
}

function config() {
  const url = PANEL_SUPABASE_URL;
  const key = PANEL_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key?.startsWith("sb_publishable_")) {
    error(503, "El servicio de acceso no está configurado.");
  }
  return { url, key };
}

export function authClient(event: RequestEvent) {
  const { url, key } = config();
  return createServerClient(url, key, {
    cookieOptions: {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: event.url.protocol === "https:",
    },
    cookies: {
      getAll: () => event.cookies.getAll(),
      setAll: (cookies) => {
        for (const { name, value, options } of cookies) {
          event.cookies.set(name, value, { ...options, path: "/" });
        }
      },
    },
  });
}

export function activationClient() {
  const { url, key } = config();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function checkStaff(event: RequestEvent) {
  const supabase = authClient(event);
  const { data, error: authError } = await supabase.auth.getUser();
  if (authError && (!authError.status || authError.status >= 500) &&
      authError.name !== "AuthSessionMissingError") {
    error(503, "El servicio de acceso no está disponible. Inténtalo más tarde.");
  }
  return { supabase, role: staffRole(data.user), operatorId: data.user?.id };
}

export async function requireStaff(event: RequestEvent) {
  const { role, supabase, operatorId } = await checkStaff(event);
  if (!role) redirect(303, "/acceso/");
  return { role, supabase, operatorId };
}

export async function readStaffCatalog(event: RequestEvent) {
  const { role, supabase } = await checkStaff(event);
  if (!role) error(401, "Se requiere una sesión autorizada.");
  const { data } = await supabase.auth.getSession();
  if (!data.session) error(401, "La sesión ha terminado.");
  const { url, key } = config();
  try {
    return await fetch(new URL("/functions/v1/catalog-read", url), {
      headers: { apikey: key, authorization: "Bearer " + data.session.access_token },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    error(503, "El catálogo no está disponible.");
  }
}

export function panelEdition() {
  if (isStagingPanel()) return "staging-2027";
  const edition = PANEL_DELEGATION_EDITION?.trim();
  if (!edition || edition === "staging-2027") error(503, "Falta configurar la edición del panel.");
  return edition;
}

export function isStagingPanel() {
  return PANEL_SUPABASE_URL === "https://thospiqlsgtsxzkbpkux.supabase.co";
}