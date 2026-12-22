import { error, fail, redirect } from "@sveltejs/kit";
import { authClient, checkStaff, isStagingPanel, staffRole } from "../../lib/server/panel-auth";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  if (!import.meta.env.PANEL_HOSTED) error(404);
  const { role } = await checkStaff(event);
  if (role) redirect(303, "/panel/");
  return { staging: isStagingPanel(), activated: event.url.searchParams.get("activada") === "1" };
};

export const actions: Actions = {
  default: async (event) => {
    if (!import.meta.env.PANEL_HOSTED) error(404);
    const form = await event.request.formData();
    const email = form.get("email");
    const password = form.get("password");
    const denied = "Comprueba tu correo y contraseña o solicita acceso a la persona administradora.";
    if (typeof email !== "string" || typeof password !== "string" ||
        !email.trim() || email.length > 254 || !password || password.length > 1024) {
      return fail(400, { message: denied });
    }
    const supabase = authClient(event);
    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: isStagingPanel() && email.trim().toLowerCase() === "test123" ? "test123@example.com" : email.trim(), password,
    });
    if (authError?.status === 429) {
      return fail(429, { message: "Espera unos minutos antes de intentarlo nuevamente." });
    }
    if (authError && (!authError.status || authError.status >= 500)) {
      return fail(503, { message: "El servicio de acceso no está disponible. Inténtalo más tarde." });
    }
    if (!data.session || !staffRole(data.user)) {
      if (data.session) await supabase.auth.signOut({ scope: "local" });
      return fail(400, { message: denied });
    }
    redirect(303, "/panel/");
  },
};
