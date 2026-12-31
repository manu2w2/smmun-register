import type { ReceiptRequirements } from "./manual-receipt";
import type { Section } from "./navigation";
import type { Row, Table } from "./tables";

export type Registration = {
  folio: string; received: string; status: string | null; people: string[]; responsible: number | null;
  official: boolean; waitlisted: boolean; batchHeld?: boolean; checked: boolean; cancelled: boolean;
  preferences: { committee: string; ids: string[] }[];
  representation: string | null; confirmed: boolean | null;
};
export type Group = {
  folio: string; cancelled_at: string | null; codes_used: number; codes_issued: number; registered: number;
  contact: { firstName: string; lastName: string; institution: string };
  requests: { id: string; kind: string; roster: string[]; roster_members: { firstName: string; lastName: string }[] | null; payment_status: string }[] | null;
};
export const missingRosterNames = "Para aprobar este pago, primero hay que verificar los nombres y apellidos de todos los integrantes de la delegación.";
export type Payment = { folio: string; group?: string; status: string; amount: number; receipt: boolean;
  people: number; kind?: "initial" | "expansion"; ownerName?: string; registration?: Registration; institution?: Group };
export type PaymentLists = { participants: Payment[]; faculty: Payment[] };
export type Staff = {
  id: string; email: string; role: string; self: boolean; suspended: boolean;
  canRecover: boolean; canManage: boolean;
};
export type Audit = { id: number; at: string; operation: string; actor: string; subject: string; owner?: string; folio?: string; detail?: object };
export type Config = {
  public_name: string;
  revision: string;
  modalities: Record<string, "waitlist" | "upcoming" | "closed"> | null;
  links: Record<string, string | null>;
  delegations: { is_open: boolean; individual_amount: number | null; pair_amount: number | null; starts_on: string;
    finance_email: string | null; privacy_version: string | null;
    upcoming: boolean; payment_instructions: string; min_age: number; max_age: number | null;
    max_committee_preferences: number; max_delegation_preferences: number;
    rules_url: string | null; privacy_url: string; rules_version: string; consent_version: string };
  faculty: { rules_url: string | null; rules_version: string | null; privacy_version: string | null; is_open: boolean; consentReady: boolean; unit_amount: number | null; privacy_url: string | null;
    upcoming: boolean; min_roster_size: number; min_expansion_size: number;
    instructions: string | null; clabe: string | null; paymentRevision: string; requirements: ReceiptRequirements };
};
export type AssignmentStatus = {
  pending: number;
  options: { id: string; name: string; committee: string }[];
  runs: { id: number; ran_at: string; examined: number; placed: number; ranks?: number[]; missed?: string[] }[];
};
export type Catalog = {
  representations: { id: string; edition: string; representation_name: string; representation_type: string;
    committee: string; allows_co_delegation: boolean; state: string; assignment_capacity?: number;
    confirmed_count?: number; reserved_count?: number }[];
  runs: { id: string; status: string; started_at: string; mode: string; altas: number | null;
    cambios: number | null; iguales: number | null; ausentes: number | null }[];
  schedule: { active: boolean; overdue: boolean } | null;
};
export type Committee = { name: string; total: number; free: number; reserved: number; occupied: number; people: number };
export type OverviewData = { people: number; payments: number; proposals: number; waiting: number; pending: number;
  committees: Committee[]; periods: { name: string; open: boolean | null; consentReady?: boolean }[];
  events: { id: number | string; date: string; action: string; owner: string; actor?: string; folio?: string }[] };
export type OverviewSnapshot = Omit<OverviewData, "events"> & { events: Audit[] };

export const titleFor = {
  registros: "Expedientes", delegaciones: "Grupos institucionales", finanzas: "Revisión de pagos", emergencias: "Emergencias",
  asignaciones: "Bandeja de asignaciones", espera: "Orden de inscripción", catalogo: "Representaciones",
  configuracion: "Controles de la edición", usuarios: "Equipo organizador", auditoria: "Historial de cambios", resumen: "",
};
export const roleNames: Record<string, string> = { finance: "Finanzas", technology: "Tecnología",
  secretary_general: "Secretaría General", consultants: "Consultorías" };
export const paymentStatus: Record<string, string> = { approved: "Aprobado", in_review: "En revisión", refunded: "Reembolsado" };
const auditActions: Record<string, string> = {
  registration_cleanup: "Limpieza de registros",
  correct_name: "Corrección de nombre", manual_faculty: "Alta de delegación oficial",
  delegation_open: "Recepción de delegaciones", faculty_open: "Recepción de faculty", tariffs: "Cambio de tarifas",
  settings_edition: "Datos de la edición", settings_modalities: "Restricciones por modalidad",
  settings_delegation: "Recepción de delegaciones", settings_faculty: "Recepción de faculty",
  settings_payment: "Datos bancarios e instrucciones", settings_ages: "Edades de inscripción",
  settings_preferences: "Límites de preferencias", settings_roster: "Mínimos de integrantes",
  settings_receipts: "Requisitos de comprobantes", settings_documents: "Documentos de Delegaciones",
  settings_faculty_documents: "Documentos de Faculty",
  faculty_codes: "Consulta de códigos colectivos",
  faculty_copy: "Consulta individual de código",
  faculty_resend: "Reenvío de códigos del grupo",
  faculty_approve: "Aprobación de pago colectivo", participant_approve: "Aprobación de pago",
  faculty_correction: "Corrección de comprobante colectivo", participant_correction: "Corrección de comprobante",
  faculty_refund: "Reembolso colectivo", participant_refund: "Reembolso", faculty_cancel: "Cancelación de DO",
  cancel_assignment: "Cancelación de asignación", delete_registration: "Eliminación de registro",
  cancel: "Cancelación de registro", confirm: "Confirmación de asignación", reserve: "Reserva o reasignación",
  waitlist_note: "Seguimiento de vacante", manual_intake: "Alta manual",
};
const date = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" });
export const rankSummary = (ranks: number[]) =>
  "Por comité preferido " + ranks.map((total, i) => `${total} en ${i + 1}.º`).join(", ");
export const dateLabel = (value: string) => date.format(new Date(value));
export const committeeLabel = (code: string) => code.toUpperCase() === "MAJOR" ? "UNMGCY" : code;
export const auditLabel = (operation: string) => auditActions[operation] ?? operation;
export function pesosToCents(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^\d{1,8}([.,]\d{1,2})?$/.test(value.trim())) return null;
  const [units, fraction = ""] = value.trim().split(/[.,]/);
  const cents = Number(units) * 100 + Number(fraction.padEnd(2, "0"));
  return cents > 0 && cents <= 2147483647 ? cents : null;
}
export const money = (cents: number | null) => cents === null ? "Pendiente de configurar"
  : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
export const modality = (people: number) => people === 2 ? "Codelegación" : "Individual";
export const assignmentLabel = (row: Registration) => row.confirmed ? "Confirmada"
  : row.representation ? "Pendiente de aprobación" : "Sin asignar";
export const paymentKind = (row: Payment) => row.kind === "initial" ? "Colectivo inicial"
  : row.kind === "expansion" ? "Ampliación" : modality(row.people);
export const periodState = (edition: { is_open: boolean; upcoming: boolean; consentReady?: boolean }) =>
  edition.is_open && edition.consentReady !== false ? "open" : edition.upcoming ? "upcoming" : "closed";
export const periodLabels = { open: "Abierto", upcoming: "Próximamente", closed: "Cerrado" };
export const missingConsentLabel = "Falta versión de consentimiento";

const responsibleName = (row: Registration) => row.responsible == null ? row.people.join(", ") : row.people[row.responsible] || row.people[0];

export function withPaymentOwners(payments: PaymentLists, registrations: Registration[], groups: Group[] = []): PaymentLists {
  const records = new Map(registrations.map(row => [row.folio, row]));
  const institutions = new Map(groups.map(row => [row.folio, row]));
  return {
    faculty: payments.faculty.map(row => {
      const institution = institutions.get(row.group ?? "");
      return { ...row, institution, ownerName: institution?.contact.institution };
    }),
    participants: payments.participants.map(row => {
      const registration = records.get(row.folio);
      return { ...row, registration, ownerName: registration && responsibleName(registration) };
    }),
  };
}

export function withActivityOwners(summary: OverviewSnapshot, registrations: Registration[], groups: Group[]) {
  const subjects = new Map<string, { owner: string; folio: string }>();
  for (const row of registrations) subjects.set(row.folio, { owner: responsibleName(row), folio: row.folio });
  for (const group of groups) {
    const info = { owner: group.contact.institution, folio: group.folio };
    subjects.set(group.folio, info);
    for (const request of group.requests ?? []) subjects.set(request.id, info);
  }
  return { ...summary, events: summary.events.map(event => {
    const record = subjects.get(event.subject);
    if (record) return { ...event, ...record };
    if (/^[a-f0-9-]{36}$/i.test(event.subject)) return { ...event, owner: "Expediente", folio: event.subject };
    return { ...event, owner: "Configuración de la edición" };
  }) };
}

// Los dos folios completos se conservan para buscar, exportar y abrir el detalle.
export function paymentTable(payments: {
  id: string; record: NonNullable<Row["record"]>; kind: string; people: number; status: string; amount: string;
}[]): Table {
  return {
    columns: ["Pago", "Expediente", "Concepto", "Personas", "Estado", "Importe esperado (MXN)", "Participantes o institución"],
    rows: payments.map(({ id, record, kind, people, status, amount }) => ({
      id, record, search: record.name,
      cells: [id, record.folio, kind, String(people), status, amount, record.name || "Sin identificar"],
      tags: { estado: status, tipo: kind },
      amount,
    })),
    filters: { estado: "Estado", tipo: "Concepto" },
  };
}

export function documentUrl(path: string | null, website: string) {
  if (!path || /[\\\s]/.test(path)) return null;
  if (/^https?:\/\//i.test(path) && URL.canParse(path)) return path;
  if (!/^\/[^/]/.test(path)) return null;

  const url = URL.parse("." + path, website.replace(/\/?$/, "/"));
  return url && ["http:", "https:"].includes(url.protocol) ? url.href : null;
}

export function configRows({ delegations: d, faculty: f, public_name, modalities }: Config) {
  const limits = Object.keys(modalities ?? {}).length;
  return [
    { id: "edition", title: "Nombre e inicio del modelo", section: "Edición", value: public_name + " · " + d.starts_on },
    { id: "faculty", title: "Faculty", section: "Recepción", value: f.consentReady ? periodLabels[periodState(f)] : missingConsentLabel },
    { id: "delegation", title: "Delegaciones", section: "Recepción", value: periodLabels[periodState(d)] },
    { id: "modalities", title: "Modalidades", section: "Recepción", value: limits ? limits + " de 4 restringidas" : "Según el cupo" },
    { id: "individual", title: "Individual", section: "Tarifa", value: money(d.individual_amount) },
    { id: "pair", title: "Codelegación", section: "Tarifa", value: money(d.pair_amount) },
    { id: "official", title: "Oficial", section: "Tarifa", value: money(f.unit_amount) },
    { id: "payment", title: "CLABE e instrucciones", section: "Pago", value: f.clabe ? "•••• " + f.clabe.slice(-4) : "Sin CLABE" },
    { id: "ages", title: "Edad al inicio", section: "Requisitos", value: d.max_age ? d.min_age + " a " + d.max_age + " años" : "Desde " + d.min_age + " años" },
    { id: "preferences", title: "Preferencias", section: "Requisitos", value: d.max_committee_preferences + " comités · " + d.max_delegation_preferences + " por comité" },
    { id: "roster", title: "Integrantes mínimos", section: "Requisitos", value: f.min_roster_size + " iniciales · " + f.min_expansion_size + " por ampliación" },
    { id: "receipts", title: "Tamaño y formatos", section: "Comprobantes", value: f.requirements.maxReceiptBytes / 1_000_000 + " MB" },
    { id: "documents", title: "Reglamento de Delegaciones", section: "Documentos", value: d.rules_url ? "Publicado" : "Sin enlace" },
    { id: "faculty_documents", title: "Reglamento de Faculty", section: "Documentos", value: f.rules_url ? "Publicado" : "Sin enlace" },
  ];
}

export function stagingTable(section: Section, data: unknown): Table {
  const table = (columns: string[], rows: Row[], filters: Record<string, string> = {}): Table => ({ columns, rows, filters });
  switch (section) {
    case "registros":
    case "asignaciones":
    case "espera": {
      const rows = data as Registration[];
      return table(["Folio", "Participantes", section === "espera" ? "Recepción" : "Modalidad", "Pago",
        section === "registros" ? "Registro" : "Asignación"],
        rows.map(row => {
          const category = modality(row.people.length);
          const status = section === "registros" ? (row.cancelled ? "Cancelado" : "Recibido") : assignmentLabel(row);
          const queue = row.cancelled ? "Cancelada" : row.representation ? "Asignada"
            : row.batchHeld ? "En espera"
            : section === "asignaciones" && row.status === "approved" && row.checked ? "Revisión manual"
            : section === "asignaciones" && row.status !== "approved" ? "En espera"
            : !row.preferences.length ? "Revisión manual" : row.status === "approved" && !row.checked ? "Elegible"
              : row.checked || row.waitlisted ? "En espera" : "Fuera de lote";
          return {
            id: row.folio, cells: [row.folio, responsibleName(row) ?? "—",
              section === "espera" ? dateLabel(row.received) : category, paymentStatus[row.status ?? ""] ?? "Sin pago", status],
            tags: { estado: status, modalidad: category, grupo: row.official ? "Oficial" : "Independiente",
              actividad: row.cancelled ? "Cancelada" : "Activa", cola: queue },
            search: row.people.join(" "), personCount: row.people.length,
          };
        }),
        section === "registros" ? { estado: "Estado", modalidad: "Modalidad", grupo: "Pertenencia", actividad: "Inscripción" }
          : section === "asignaciones" ? { modalidad: "Modalidad", cola: "Cola", estado: "Asignación" }
            : { modalidad: "Modalidad", grupo: "Pertenencia" });
    }
    case "delegaciones":
      return table(["Folio", "Institución", "Pagados activos", "Inscritos", "Estado"],
        (data as Group[]).map(row => ({ id: row.folio, cells: [row.folio, row.contact.institution,
          String(row.codes_issued), String(row.registered), row.cancelled_at ? "Cancelada" : "Activa"], tags: {},
          search: [row.contact.firstName, row.contact.lastName].join(" ") })));
    case "finanzas": {
      const payments = data as PaymentLists;
      return paymentTable([...payments.faculty, ...payments.participants].map(row => ({
        id: row.folio, kind: paymentKind(row), people: row.people,
        status: paymentStatus[row.status] ?? "—", amount: money(row.amount),
        record: {
          section: row.group ? "delegaciones" : "registros", folio: row.group ?? row.folio, name: row.ownerName,
          ...(row.status === "in_review" && row.institution?.requests?.find(r => r.id === row.folio)?.roster_members === null
            ? { namesPending: true } : {}),
        },
      })));
    }
    case "catalogo":
      return table(["Representación", "Comité", "Tipo", "Codelegación", "Plazas", "Estado"],
        (data as Catalog).representations.map(row => ({ id: row.id,
          cells: [row.representation_name, committeeLabel(row.committee), row.representation_type, row.allows_co_delegation ? "Sí" : "No",
            (row.assignment_capacity ?? 1) > 1 ? `${(row.confirmed_count ?? 0) + (row.reserved_count ?? 0)}/${row.assignment_capacity} asignadas o reservadas` : "1", row.state],
          tags: { comite: committeeLabel(row.committee), estado: row.state } })),
        { comite: "Comité", estado: "Estado" });
    case "configuracion":
      return table(["Configuración", "Ámbito", "Valor"],
        configRows(data as Config).map(row => ({ id: row.id, cells: [row.title, row.section, row.value], tags: {} })));
    case "usuarios":
      return table(["Usuario", "Rol", "Estado"],
        (data as Staff[]).map(row => ({ id: row.id, cells: [row.email, roleNames[row.role] ?? row.role,
          row.suspended ? "Suspendida" : "Activa"], tags: {} })));
    case "auditoria":
      return table(["Evento", "Fecha", "Actor", "Acción", "Expediente"],
        (data as Audit[]).map(row => {
          const timestamp = dateLabel(row.at);
          const action = auditLabel(row.operation);
          return { id: String(row.id), cells: [String(row.id), timestamp, row.actor, action, row.subject || "—"],
            tags: { fecha: timestamp.split(",")[0], actor: row.actor, accion: action, folio: row.subject } };
        }), { fecha: "Fecha", actor: "Actor", accion: "Acción", folio: "Folio" });
    default:
      return table([], []);
  }
}

export function tableCsv(columns: string[], rows: Row[]) {
  return [columns, ...rows.map(row => row.cells)]
    .map(row => row.map(cell => {
      const safe = /^[\t\r\n]|^\s*[=+@-]/.test(cell) ? "'" + cell : cell;
      return '"' + safe.replaceAll('"', '""') + '"';
    }).join(",")).join("\r\n");
}

export function exportTable(section: Section, columns: string[], rows: Row[]) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + tableCsv(columns, rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "smmun-" + section + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
