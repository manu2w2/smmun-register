export const sections = [
  ["resumen", "Resumen"],
  ["registros", "Registros"],
  ["delegaciones", "Delegaciones oficiales"],
  ["finanzas", "Finanzas"],
  ["asignaciones", "Asignaciones"],
  ["espera", "Lista de espera"],
  ["catalogo", "Catálogo"],
  ["configuracion", "Configuración"],
  ["usuarios", "Usuarios y permisos"],
  ["auditoria", "Auditoría"],
] as const;
export type Section = (typeof sections)[number][0];
export const roles = [
  "Tecnología",
  "Secretaría General",
  "Finanzas",
  "Consultorías",
] as const;
export type Role = (typeof roles)[number];
export const financial = (role: Role) =>
  role === "Finanzas" || role === "Consultorías";
export const staff = roles.map((role, i) => ({
  id: "CO-0" + (i + 1),
  name: ["Alex Sol", "Mar Vega", "Luz Alba", "Paz Río"][i],
  role,
}));
export type Registration = {
  id: string;
  members: string[];
  school: string;
  official: boolean;
  date: string;
  status: "Recibido" | "En revisión" | "Aprobado" | "Cancelado";
  preferences: string[];
  seat?: string;
  confirmed?: boolean;
  waiting?: boolean;
};
export type Payment = {
  id: string;
  owner: string;
  type: string;
  state: "Aprobado" | "En revisión" | "Reembolsado";
  amount: number;
  people: number;
};
export const group = "DO-0001";
export const committees = [
  "Asamblea General",
  "Consejo Económico",
  "Consejo de Seguridad",
];
const countries = [
  "México",
  "Brasil",
  "Chile",
  "Canadá",
  "Francia",
  "Japón",
  "India",
  "Italia",
  "Egipto",
  "Kenia",
  "Perú",
  "Ghana",
  "Suecia",
  "Grecia",
  "España",
  "Noruega",
  "Senegal",
  "Panamá",
  "Bélgica",
  "Austria",
  "Ecuador",
  "Irlanda",
  "Uruguay",
  "Colombia",
  "Argentina",
];
export const seats = committees.flatMap((committee, i) =>
  countries.slice(0, [25, 12, 8][i]).map((name, j) => ({
    id: committee + " · " + name,
    committee,
    name,
    pair: j !== 24,
    type: "País",
  })),
);
const seat = (committee: number, index: number) =>
  committees[committee] + " · " + countries[index];
const names = [
  "Alma Vega",
  "Leo Prado",
  "Inés Sol",
  "Teo Luna",
  "Nora Alba",
  "Lía Valle",
  "Darío Río",
  "Sol Pino",
];
export const registrations: Registration[] = [];
function add(members: string[], fields: Partial<Registration> = {}) {
  const n = registrations.length + 1;
  registrations.push({
    id: "DEL-" + String(n).padStart(4, "0"),
    members,
    school: "Instituto Horizonte",
    official: false,
    date:
      "2027-02-" +
      String(1 + Math.floor(n / 4)).padStart(2, "0") +
      "T" +
      String(8 + (n % 4)).padStart(2, "0") +
      ":00",
    status: "Recibido",
    preferences: [seat(1, 0), seat(2, 1), seat(0, 22)],
    ...fields,
  });
}
add([names[0], names[1]], {
  official: true,
  seat: seat(1, 0),
  status: "En revisión",
});
add([names[2]], {
  official: true,
  seat: seat(2, 1),
  confirmed: true,
  status: "Aprobado",
});
add([names[3], names[4]], { official: true });
add([names[5]], { waiting: true });
add([names[6]], { waiting: true, preferences: [] });
add([names[7]]);
add(["Elia Sur", "Ciro Paz"]);
add(["Ariel Costa"], { status: "Cancelado" });
for (let i = 0; i < 22; i++) {
  add(["Participante A" + (i + 1), "Participante B" + (i + 1)], {
    school: "Colegio del Sur",
    seat: seat(0, i),
    confirmed: true,
    status: "Aprobado",
    preferences: [seat(0, i)],
  });
}
add(["Ada Mar"], {
  waiting: true,
  preferences: [seat(0, 0), seat(1, 0), seat(2, 1)],
});
// La excepción conserva las preferencias enviadas antes de la revisión manual.
registrations[0].preferences = [
  seat(2, 0),
  seat(2, 1),
  seat(2, 2),
  seat(0, 0),
  seat(0, 1),
  seat(0, 2),
  seat(1, 3),
  seat(1, 4),
  seat(1, 5),
];
export const payments: Payment[] = [
  {
    id: "PAG-0001",
    owner: group,
    type: "Colectivo inicial",
    state: "Aprobado",
    amount: 4000,
    people: 20,
  },
  {
    id: "PAG-0002",
    owner: group,
    type: "Ampliación",
    state: "En revisión",
    amount: 400,
    people: 2,
  },
  ...registrations
    .filter((r) => !r.official && r !== registrations[3])
    .map((r, i): Payment => ({
      id: "PAG-" + String(i + 3).padStart(4, "0"),
      owner: r.id,
      type: r.members.length === 2 ? "Codelegación" : "Individual",
      state:
        r.status === "Cancelado"
          ? "Reembolsado"
          : r === registrations[5]
            ? "En revisión"
            : "Aprobado",
      amount: 200 * r.members.length,
      people: r.members.length,
    })),
];
export const roster = [
  ...registrations.filter((r) => r.official).flatMap((r) => r.members),
  ...Array.from({ length: 15 }, (_, i) => "Integrante previsto " + (i + 6)),
];
export const officialMembers = registrations
  .filter((r) => r.official && r.status !== "Cancelado")
  .flatMap((r) => r.members);
export const paymentFor = (r: Registration) =>
  payments.find((p) => p.owner === (r.official ? group : r.id));
export const modality = (r: Registration) =>
  r.members.length === 2 ? "Codelegación" : "Individual";
export const assignment = (r: Registration) =>
  r.seat
    ? r.confirmed
      ? "Confirmada"
      : "Pendiente de aprobación"
    : "Sin asignar";
export const eligible = registrations.filter(
  (r) =>
    !r.seat &&
    !r.waiting &&
    r.status !== "Cancelado" &&
    r.preferences.length &&
    paymentFor(r)?.state === "Aprobado",
);
export function occupancy(committee: string) {
  const active = registrations.filter((r) =>
    r.seat?.startsWith(committee + " · "),
  );
  const total = seats.filter((s) => s.committee === committee).length;
  const occupied = active.filter((r) => r.confirmed).length;
  return {
    total,
    occupied,
    reserved: active.length - occupied,
    free: total - active.length,
    people: active.reduce((n, r) => n + r.members.length, 0),
    percent: Math.round((active.length / total) * 100),
  };
}
export const seatState = (id: string) => {
  const r = registrations.find((r) => r.seat === id);
  return r ? (r.confirmed ? "Ocupada" : "Reservada") : "Libre";
};
export function compatible(r: Registration, released?: string) {
  return seats.filter(
    (s) =>
      (seatState(s.id) === "Libre" || s.id === released) &&
      s.id !== r.seat &&
      (r.members.length === 1 || s.pair) &&
      occupancy(s.committee).people +
        r.members.length -
        registrations
          .filter(
            (x) =>
              x.seat?.startsWith(s.committee + " · ") &&
              (x.id === r.id || x.seat === released),
          )
          .reduce((n, x) => n + x.members.length, 0) <=
        45,
  );
}
export const events = [
  {
    id: "AUD-003",
    date: "2027-02-09",
    actor: "Luz Alba",
    action: "Corrección de comprobante",
    owner: "DEL-0006",
    before: "Comprobante recibido",
    after: "En revisión · corrección solicitada",
    reason: "Referencia de pago ilegible",
  },
  {
    id: "AUD-002",
    date: "2027-02-08",
    actor: "Alex Sol",
    action: "Excepción de asignación",
    owner: "DEL-0001",
    before: "Sin asignar",
    after: seat(1, 0),
    reason: "Alternativa revisada con el responsable",
  },
  {
    id: "AUD-001",
    date: "2027-02-07",
    actor: "Paz Río",
    action: "Cancelación de DO",
    owner: "DO-0002",
    before: "Delegación activa",
    after: "Cancelada · códigos invalidados",
    reason: "Retiro institucional solicitado por faculty",
  },
];
export const groups = [group, "DO-0002"];
export const groupName = (id: string) =>
  id === group ? "Instituto Horizonte" : "Instituto del Lago";
export const money = (value: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(
    value,
  );
export const periods = [
  { name: "Faculty", open: false },
  { name: "Delegaciones", open: true },
];
