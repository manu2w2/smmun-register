import type { Handle } from "@sveltejs/kit/hooks";

export const handle: Handle = async ({ event, resolve }) => {
  const isInternal = /^\/(panel|catalogo|acceso|activar|api\/catalog)(?:\/|$)/.test(event.url.pathname);
  if (isInternal && import.meta.env.PANEL_HOSTED) {
    event.setHeaders({
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow",
    });
  }
  return resolve(event);
};
