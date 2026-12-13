import {
  registrations,
  payments,
  seatState,
  seats,
  assignment,
  paymentFor,
  modality,
  events,
  group,
  groups,
  roster,
  groupName,
  staff,
  periods,
  eligible,
  officialMembers,
  type Section,
} from "./model";
export type Row = {
  id: string;
  cells: string[];
  tags: Record<string, string>;
  record?: { section: "registros" | "delegaciones"; folio: string; name?: string };
  search?: string;
  personCount?: number;
};
export type Table = {
  columns: string[];
  rows: Row[];
  filters: Record<string, string>;
};
export function tableFor(section: Section): Table {
  const table = (
    columns: string[],
    rows: Row[],
    filters: Record<string, string> = {},
  ): Table => ({ columns, rows, filters });
  if (
    section === "registros" ||
    section === "asignaciones" ||
    section === "espera"
  ) {
    const people =
      section === "espera"
        ? registrations
            .filter((r) => r.waiting)
            .sort((a, b) => a.date.localeCompare(b.date))
        : registrations;
    return table(
      [
        "Folio",
        "Responsable",
        section === "espera" ? "Recepción" : "Modalidad",
        "Pago",
        section === "registros" ? "Registro" : "Asignación",
      ],
      people.map((r) => {
        const pay = paymentFor(r)?.state || "Sin pago";
        const state = section === "registros" ? r.status : assignment(r);
        return {
          id: r.id,
          cells: [
            r.id,
            r.members[0],
            section === "espera" ? r.date.replace("T", " ") : modality(r),
            pay,
            state,
          ],
          tags: {
            estado: state,
            modalidad: modality(r),
            grupo: r.official ? "Oficial" : "Independiente",
            actividad: r.status === "Cancelado" ? "Cancelada" : "Activa",
            cola: eligible.includes(r)
              ? "Elegible"
              : r.waiting
                ? r.preferences.length
                  ? "En espera"
                  : "Revisión manual"
                : r.seat
                  ? "Asignada"
                  : "Fuera de lote",
          },
          search: [r.school, ...r.members].join(" "),
          personCount: r.members.length,
        };
      }),
      section === "asignaciones"
        ? { estado: "Asignación", cola: "Cola", modalidad: "Modalidad" }
        : section === "registros"
          ? {
              estado: "Estado",
              modalidad: "Modalidad",
              grupo: "Pertenencia",
              actividad: "Inscripción",
            }
          : { modalidad: "Modalidad", grupo: "Pertenencia" },
    );
  }
  if (section === "finanzas")
    return table(
      ["Pago", "Expediente", "Concepto", "Personas", "Estado"],
      payments.map((p) => {
        const name = registrations.find((r) => r.id === p.owner)?.members[0];
        return {
          id: p.id,
          cells: [p.id, p.owner, p.type, String(p.people), p.state],
          tags: { estado: p.state, tipo: p.type },
          record: { section: groups.includes(p.owner) ? "delegaciones" : "registros", folio: p.owner, name },
          search: name,
        };
      }),
      { estado: "Estado", tipo: "Concepto" },
    );
  if (section === "delegaciones")
    return table(
      ["Folio", "Institución", "Pagados activos", "Inscritos", "Estado"],
      groups.map((id) => ({
        id,
        cells: [
          id,
          groupName(id),
          String(id === group ? roster.length : 0),
          String(id === group ? officialMembers.length : 0),
          id === group ? "Activa" : "Cancelada",
        ],
        tags: {},
      })),
    );
  if (section === "catalogo")
    return table(
      ["Representación", "Comité", "Tipo", "Codelegación", "Estado"],
      seats.map((s) => ({
        id: s.id,
        cells: [
          s.name,
          s.committee,
          s.type,
          s.pair ? "Sí" : "No",
          seatState(s.id),
        ],
        tags: {
          comite: s.committee,
          estado: seatState(s.id),
          edicion: "Our Spark 2027",
        },
      })),
      { edicion: "Edición", comite: "Comité", estado: "Estado" },
    );
  if (section === "auditoria")
    return table(
      ["Evento", "Fecha", "Actor", "Acción", "Expediente"],
      events.map((e) => ({
        id: e.id,
        cells: [e.id, e.date, e.actor, e.action, e.owner],
        tags: {
          fecha: e.date,
          actor: e.actor,
          accion: e.action,
          folio: e.owner,
        },
      })),
      { fecha: "Fecha", actor: "Actor", accion: "Acción", folio: "Folio" },
    );
  if (section === "usuarios")
    return table(
      ["Usuario", "Nombre", "Rol"],
      staff.map((s) => ({ id: s.id, cells: [s.id, s.name, s.role], tags: {} })),
    );
  const configs = [
    ...periods.map((p) => [
      p.name,
      "Recepción",
      p.open ? "Abierto" : "Cerrado",
    ]),
    ...["Individual", "Codelegación", "Oficial"].map((x) => [
      x,
      "Tarifa",
      "Pendiente de configurar",
    ]),
    ...[
      "Inicio del modelo",
      "Reglamento",
      "Guías de estudio",
      "Documentos de comité",
      "Requisitos",
    ].map((x) => [x, "Edición", "Pendiente de configurar"]),
  ];
  return table(
    ["Configuración", "Ámbito", "Valor"],
    configs.map((c) => ({ id: c[0], cells: c, tags: {} })),
  );
}
