import { defineEnvVars } from "@sveltejs/kit/env";

export const variables = defineEnvVars({
  PANEL_SUPABASE_URL: { schema: (value) => value },
  PANEL_SUPABASE_PUBLISHABLE_KEY: { schema: (value) => value },
  PANEL_DELEGATION_EDITION: { schema: (value) => value },
});
