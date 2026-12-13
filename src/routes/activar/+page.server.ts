import { error, fail, redirect } from "@sveltejs/kit";
import { activationClient, staffRole } from "../../lib/server/panel-auth";
import type { Actions } from "./$types";

export function load() {
  if (!import.meta.env.PANEL_HOSTED) error(404);
}

export const actions: Actions = {
  default: async ({ request }) => {
    if (!import.meta.env.PANEL_HOSTED) error(404);
    const form = await request.formData();
    const token = form.get("token");
    const password = form.get("password");
    const invalidLink = "Solicita un enlace nuevo a la persona administradora.";
    if (typeof token !== "string" || !/^[a-f0-9]{56,64}$/i.test(token)) {
      return fail(400, { message: invalidLink, expired: true, field: null });
    }
    if (typeof password !== "string" || password.length < 12 || password.length > 64 ||
        new TextEncoder().encode(password).length > 72) {
      return fail(400, { message: "Usa entre 12 y 64 caracteres. Si incluyes símbolos especiales, prueba con una contraseña más corta.", expired: false, field: "password" });
    }
    if (password !== form.get("confirmation")) {
      return fail(400, { message: "Las contraseñas no coinciden. Revisa el segundo campo.", expired: false, field: "confirmation" });
    }
    const supabase = activationClient();
    const { data, error: verifyError } = await supabase.auth.verifyOtp({ token_hash: token, type: "recovery" });
    if (verifyError || !staffRole(data.user)) {
      return fail(400, { message: "El enlace ya no es válido. " + invalidLink, expired: true, field: null });
    }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    await supabase.auth.signOut({ scope: "local" });
    if (updateError) {
      return fail(400, { message: "No se pudo guardar la contraseña. " + invalidLink, expired: true, field: null });
    }
    redirect(303, "/acceso/?activada=1");
  },
};
