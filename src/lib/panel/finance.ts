import { deserialize } from "$app/forms";
import { invalidateAll } from "$app/navigation";
import { resolve } from "$app/paths";
import { panelLink } from "./links";
import type { Row } from "./tables";

export type FinanceCode = {
  name: string;
  code: string | null;
  status: "Disponible" | "Utilizado" | "Revocado";
};

function kind(row: Row) {
  return row.record?.section === "delegaciones" ? "faculty" : "participant";
}

export function receiptUrl(row: Row, download: boolean) {
  const query = new URLSearchParams({ kind: kind(row), folio: row.id });
  if (download) query.set("download", "1");
  return resolve("/panel/comprobante") + "/?" + query;
}

async function submit(row: Row, operation: string, reason = "") {
  const body = new FormData();
  body.set("subject", row.id);
  body.set("operation", operation);
  if (reason) body.set("reason", reason);
  let result;
  try {
    const response = await fetch(panelLink("finanzas"), {
      method: "POST", body, headers: { accept: "application/json", "x-sveltekit-action": "true" },
      cache: "no-store",
    });
    result = deserialize(await response.text());
  } catch {
    throw new Error("No se recibió una respuesta válida. Comprueba el estado del pago antes de reintentar.");
  }
  if (result.type === "success") return result.data;
  throw new Error(result.type === "failure" && typeof result.data?.message === "string"
    ? result.data.message : "No se completó la operación. Comprueba tu sesión e inténtalo de nuevo.");
}

export async function review(row: Row, action: "approve" | "correction" | "refund", reason: string, demo: boolean) {
  if (action !== "approve" && !reason.trim()) throw new Error("Escribe el motivo.");
  if (demo) {
    if (action === "refund" && kind(row) === "faculty" &&
        (await loadCodes(row, true)).some(item => item.status === "Utilizado")) {
      throw new Error("El pago tiene códigos utilizados. No se puede registrar el reembolso.");
    }
    return;
  }
  await submit(row, kind(row) + "_" + action, reason.trim());
  await invalidateAll();
}

export async function loadCodes(row: Row, demo: boolean): Promise<FinanceCode[]> {
  if (kind(row) !== "faculty") return [];
  if (import.meta.env.DEV && demo) {
    const { roster, officialMembers } = await import("./model");
    const initial = row.id === "PAG-0001";
    return Array.from({ length: Number(row.cells[3]) }, (_, index) => {
      const name = initial ? roster[index] : "Integrante adicional " + (index + 1);
      return {
        name, code: "DEMO-" + row.id + "-" + (index + 1),
        status: row.tags.estado === "Reembolsado" ? "Revocado" :
          officialMembers.includes(name) ? "Utilizado" : "Disponible",
      };
    });
  }
  const data = await submit(row, "faculty_codes");
  if (!Array.isArray(data?.codes)) throw new Error("No se pudieron consultar los códigos.");
  return data.codes;
}
