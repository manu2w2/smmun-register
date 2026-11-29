import { error, redirect } from "@sveltejs/kit";
import { authClient } from "../../../lib/server/panel-auth";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async (event) => {
  if (!import.meta.env.PANEL_HOSTED) error(404);
  const { error: authError } = await authClient(event).auth.signOut({ scope: "local" });
  if (authError && authError.name !== "AuthSessionMissingError") {
    error(503, "No se pudo cerrar sesión. Inténtalo de nuevo.");
  }
  redirect(303, "/acceso/");
};
