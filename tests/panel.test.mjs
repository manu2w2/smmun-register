import { manualReceipt } from "../src/lib/panel/manual-receipt.ts";
import { manualOutcome, manualPreferences, reserveManualSubmission } from "../src/lib/panel/manual-submission.ts";
import { catalog, canBatch } from "../src/lib/panel/assignments.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  compatible,
  eligible,
  group,
  occupancy,
  officialMembers,
  paymentFor,
  registrations,
  roster,
  seats,
  seatState,
} from "../src/lib/panel/model.ts";
import { documentUrl, rankSummary, withActivityOwners, pesosToCents, stagingTable, tableCsv, withPaymentOwners } from "../src/lib/panel/staging-presentation.ts";
import { sections } from "../src/lib/panel/navigation.ts";
import { committeeFilterValue, emergencyCell, filterEmergencyRows } from "../src/lib/panel/emergency-report.ts";
import { emergencyWorkbook } from "../src/lib/server/emergency-workbook.ts";
import { demoEmergencyRows } from "../src/lib/server/emergency-report-demo.ts";

test("Emergencias reúne las respuestas actuales y anteriores sin perder datos", () => {
  const needs = row => emergencyCell(row, "specificNeeds");
  assert.equal(needs({ specificNeeds: "Acceso sin escalones" }), "Acceso sin escalones");
  assert.equal(needs({ specificNeeds: " ", medical: null }), "");
  assert.equal(needs(demoEmergencyRows[0]), [
    "Alergias y restricciones alimentarias: Cacahuate",
    "Accesibilidad: Ninguna",
    "Observaciones médicas: Ninguna",
  ].join("\n"));
  assert.equal(needs({ specificNeeds: "Apoyo", medical: "Asma" }), "Apoyo\nObservaciones médicas: Asma");
});

test("Emergencias combina filtros y mantiene identificables los registros sin comité", async () => {
  const [alma, leo, ines] = demoEmergencyRows;
  const rows = [alma, leo, ines, { ...ines, committee: "CSNU" }];
  assert.deepEqual(filterEmergencyRows(rows, committeeFilterValue("CSNU"), "Instituto Norte"), [alma, leo]);
  assert.deepEqual(filterEmergencyRows(rows, committeeFilterValue(null), ""), [ines]);
  assert.deepEqual(filterEmergencyRows(rows, committeeFilterValue(null), "Instituto Norte"), []);
  assert.equal(emergencyCell(ines, "committee"), "Sin comité asignado");
  const workbook = await emergencyWorkbook([ines]);
  assert.equal(workbook.readUInt32LE(0), 0x04034b50);
});

test("El menú mantiene los destinos de operación, consulta y administración", () => {
  const destinations = new Map(sections.map(([id, , category]) => [id, category]));
  assert.equal(destinations.size, sections.length);
  assert.equal(destinations.get("espera"), "Operación");
  assert.equal(destinations.get("auditoria"), "Consulta");
  assert.equal(destinations.get("usuarios"), "Administración");
});

test("Las tarifas se escriben en pesos y se convierten exactamente a centavos", () => {
  for (const [input, cents] of [["250", 25000], ["250.50", 25050], ["0,01", 1], ["1.1", 110], ["21474836.47", 2147483647]]) {
    assert.equal(pesosToCents(input), cents);
  }
  for (const invalid of ["", null, "0", "-1", "1.001", "1e3", "1,000.00", "21474836.48"]) {
    assert.equal(pesosToCents(invalid), null);
  }
});

test("Finanzas enlaza al responsable sin perder los folios de pago y expediente", () => {
  const base = { status: "in_review", amount: 200, receipt: true };
  const payments = {
    participants: [
      { ...base, folio: "registro-pareja", people: 2 },
      { ...base, folio: "registro-sin-nombre", people: 1 },
    ],
    faculty: [{ ...base, folio: "pago-colectivo", group: "delegacion-oficial", people: 4, kind: "initial" }],
  };
  const enriched = withPaymentOwners(payments, [
    { folio: "registro-pareja", people: ["Alma Vega", "Leo Prado"], responsible: 1 },
  ]);
  const [collective, pair, missing] = stagingTable("finanzas", enriched).rows;

  assert.deepEqual(pair.cells.slice(0, 2), ["registro-pareja", "registro-pareja"]);
  assert.deepEqual(pair.record, { section: "registros", folio: "registro-pareja", name: "Leo Prado" });
  assert.equal(pair.search, "Leo Prado");
  assert.deepEqual(missing.record, { section: "registros", folio: "registro-sin-nombre", name: undefined });
  assert.deepEqual(collective.cells.slice(0, 2), ["pago-colectivo", "delegacion-oficial"]);
  assert.deepEqual(collective.record, { section: "delegaciones", folio: "delegacion-oficial", name: undefined });
});

test("los códigos pagados y los integrantes inscritos tienen conteos independientes", () => {
  assert.equal(roster.length, 20);
  assert.equal(officialMembers.length, 5);
  const pair = registrations.find(
    (r) => r.official && r.members.length === 2 && !r.seat,
  );
  assert.equal(paymentFor(pair).owner, group);
  assert.equal(eligible.filter((r) => r.id === pair.id).length, 1);
});

test("Finanzas identifica el pago colectivo por delegación y exporta solo las filas seleccionadas", () => {
  const base = { kind: "initial", status: "in_review", amount: 245050, people: 10 };
  const payments = { participants: [], faculty: [
    { ...base, folio: "pago-1", group: "grupo-2" },
    { ...base, folio: "pago-2", group: "grupo-1" },
  ] };
  const enriched = withPaymentOwners(payments, [], [
    { folio: "grupo-1", contact: { institution: "Otra institución" } },
    { folio: "grupo-2", contact: { institution: 'Instituto "Sur"' } },
  ]);
  const { columns, rows } = stagingTable("finanzas", enriched);
  assert.equal(rows[0].record.name, 'Instituto "Sur"');
  assert.equal(rows[0].search, rows[0].record.name);
  assert.equal(rows[0].amount, "$2,450.50");
  assert.equal(rows[0].cells.length, columns.length);
  assert.deepEqual(rows[0].tags, { estado: "En revisión", tipo: "Colectivo inicial" });
  const csv = tableCsv(columns, [rows[0]]);
  assert.ok(csv.includes('"pago-1","grupo-2"'));
  assert.ok(csv.includes('"$2,450.50","Instituto ""Sur"""'));
  assert.ok(!csv.includes("pago-2"));
  assert.ok(!payments.faculty[0].ownerName);
});

test("Finanzas bloquea solo el pago pendiente cuya lista no tiene nombres verificados", () => {
  const faculty = ["inicial", "ampliacion", "anterior"].map(folio => ({
    folio, group: "grupo", status: folio === "anterior" ? "approved" : "in_review", people: 1, amount: 10000,
  }));
  const payments = withPaymentOwners({ faculty, participants: [] }, [], [{
    folio: "grupo", contact: { institution: "Escuela" }, requests: [
      { id: "ampliacion", roster_members: null },
      { id: "inicial", roster_members: [{ firstName: "Ana", lastName: "Uno" }] },
      { id: "anterior", roster_members: null },
    ],
  }]);
  const { rows } = stagingTable("finanzas", payments);
  assert.deepEqual(rows.filter(row => row.record.namesPending).map(row => row.id), ["ampliacion"]);
});

test("La bandeja de elegibles distingue primera evaluación, revisión de pago y plaza asignada", () => {
  const row = { people: ["Participante"], responsible: 0, status: "approved",
    preferences: [{ committee: "CSNU", ids: ["a"] }], received: "2026-12-01T00:00:00Z" };
  const { rows } = stagingTable("asignaciones", [
    { ...row, folio: "nuevo" }, { ...row, folio: "revisado", checked: true },
    { ...row, folio: "pendiente", status: "in_review" }, { ...row, folio: "cancelado", cancelled: true },
    { ...row, folio: "asignado", representation: "a" }, { ...row, folio: "manual", preferences: [] },
  ]);
  assert.deepEqual(rows.filter(r => r.tags.cola === "Elegible").map(r => r.id), ["nuevo"]);
});

test("el lote excluye solicitudes sin preferencias, en espera o sin pago aprobado", () => {
  const manual = registrations.find((r) => !r.preferences.length);
  assert.equal(paymentFor(manual).state, "Aprobado");
  assert.ok(!eligible.includes(manual));
  assert.ok(eligible.length > 0);
  for (const r of eligible) {
    assert.equal(paymentFor(r).state, "Aprobado");
    assert.ok(
      r.preferences.length && !r.waiting && !r.seat && r.status !== "Cancelado",
    );
  }
});

test("una plaza física restante admite una persona y excluye una pareja", () => {
  const committee = "Asamblea General";
  assert.equal(occupancy(committee).people, 44);
  const singles = registrations.find((r) => r.members.length === 1 && !r.seat);
  const pair = registrations.find((r) => r.members.length === 2 && !r.seat);
  assert.ok(compatible(singles).some((s) => s.committee === committee));
  assert.ok(compatible(pair).every((s) => s.committee !== committee && s.pair));
});

test("la simulación de una liberación deja intacta la reserva original", () => {
  const reserved = registrations.find((r) => r.seat && !r.confirmed).seat;
  const waiting = registrations.find((r) => r.waiting);
  assert.equal(seatState(reserved), "Reservada");
  assert.ok(!compatible(waiting).some((s) => s.id === reserved));
  assert.ok(compatible(waiting, reserved).some((s) => s.id === reserved));
  assert.equal(seatState(reserved), "Reservada");
  for (const s of seats)
    assert.ok(registrations.filter((r) => r.seat === s.id).length <= 1);
});

test("Actividad resuelve el folio de inscripción y el de la institución para pagos colectivos", () => {
  const events = ["pareja", "pago", "grupo", ""].map(subject => ({ subject, actor: "operador" }));
  const { events: activity } = withActivityOwners({ events },
    [{ folio: "pareja", people: ["Participante", "Responsable"], responsible: 1 }],
    [{ folio: "grupo", contact: { institution: "Escuela" }, requests: [{ id: "pago" }] }]);
  assert.deepEqual(activity.map(({ owner, folio }) => [owner, folio]), [
    ["Responsable", "pareja"], ["Escuela", "grupo"], ["Escuela", "grupo"], ["Configuración de la edición", undefined],
  ]);
});

test("Al cambiar una reserva pendiente se muestran primero las preferencias libres en el orden solicitado", () => {
  const options = ["A", "B", "C", "D", "E", "F", "G", "H", "I"].map(id => ({
    id, available: id !== "F", pair: id !== "G", committee: id < "D" ? "OMS" : "CDPD",
  }));
  const row = {
    folio: "1", people: ["Ana", "Leo"], representation: "B", confirmed: false,
    preferences: [{ committee: "CDPD", ids: ["I", "F", "D"] }, { committee: "OMS", ids: ["B", "C"] }],
  };
  const rows = [row, { ...row, folio: "2", representation: "E" }];
  const ids = record => catalog({ options, rows: [record, rows[1]] }).choices(record).map(o => o.id);
  assert.deepEqual(ids(row), ["I", "D", "C", "A", "H"]);
  assert.deepEqual(ids({ ...row, preferences: [{ ids: ["B", "E", "F", "G"] }] }), ["A", "C", "D", "H", "I"]);
  assert.deepEqual(ids({ ...row, confirmed: true }), ["A", "C", "D", "H", "I"]);
  assert.deepEqual(ids({ ...row, representation: null }), ["A", "B", "C", "D", "H", "I"]);
});

test("Asignaciones calcula cupo por persona, respeta la reserva propia y distingue revisión manual", () => {
  const rows = Array.from({ length: 22 }, (_, i) => ({
    folio: String(i), people: ["A", "B"], representation: String(i), confirmed: i !== 0,
  }));
  const options = Array.from({ length: 25 }, (_, i) => ({
    id: String(i), available: i !== 24, committee: "OMS", pair: i !== 23,
  }));
  const { availability, groups } = catalog({ rows, options });
  assert.equal(groups.get("oms").people, 44);
  const pair = { folio: "X", people: ["A", "B"], preferences: [{}], status: "approved", checked: true };
  assert.equal(availability(pair, "0"), "Reservada");
  assert.equal(availability(pair, "1"), "Ocupada");
  assert.equal(availability(pair, "22"), "Sin cupo");
  assert.equal(availability(pair, "23"), "Solo individual");
  assert.equal(availability(pair, "24"), "No disponible");
  assert.equal(availability(rows[0], "0"), "Reserva actual");
  assert.equal(availability(rows[0], "22"), "Libre");
  assert.equal(availability({ ...pair, people: ["A"] }, "22"), "Libre");
  assert.equal(canBatch(pair), true);
  const held = { ...pair, checked: false, waitlisted: true, batchHeld: true };
  assert.equal(canBatch(held), false);
  assert.equal(stagingTable("asignaciones", [held]).rows[0].tags.cola, "En espera");
  assert.equal(canBatch({ ...held, batchHeld: false }), true);
  assert.equal(canBatch({ ...pair, cancelled: true }), false);
  assert.equal(stagingTable("asignaciones", [pair]).rows[0].tags.cola, "Revisión manual");
});

test("MAJOR admite dos inscripciones independientes por región y nunca una codelegación", () => {
  const options = [{ id: "region", name: "América Latina", committee: "MAJOR", pair: false, available: true, capacity: 2 }];
  const first = { folio: "1", people: ["Ana"], representation: "region", confirmed: true };
  const second = { folio: "2", people: ["Leo"], representation: "region", confirmed: false };
  const third = { folio: "3", people: ["Sol"], representation: null, preferences: [] };
  const one = catalog({ options, rows: [first] });
  assert.equal(one.remaining("region"), 1);
  assert.equal(one.availability(third, "region"), "Libre");
  assert.equal(one.availability({ ...third, people: ["A", "B"] }, "region"), "Solo individual");
  const listing = stagingTable("catalogo", { representations: [{ committee: "MAJOR", representation_name: "Caribe" }] });
  assert.equal(listing.rows[0].cells[1], "UNMGCY");
  assert.equal(listing.rows[0].tags.comite, "UNMGCY");
  assert.deepEqual(one.groups.get("major"), { name: "UNMGCY", total: 2, occupied: 1, reserved: 0, free: 1, people: 1 });
  const full = catalog({ options, rows: [first, second] });
  assert.equal(full.remaining("region"), 0);
  assert.equal(full.availability(third, "region"), "Reservada");
  assert.equal(full.availability(first, "region"), "Asignación actual");
  assert.equal(full.availability(second, "region"), "Reserva actual");
  assert.deepEqual(full.groups.get("major"), { name: "UNMGCY", total: 2, occupied: 1, reserved: 1, free: 0, people: 2 });
  assert.equal(catalog({ options, rows: [first, { ...second, confirmed: true }] }).availability(third, "region"), "Ocupada");
  assert.equal(catalog({ options, rows: [first, { ...second, cancelled: true }] }).availability(third, "region"), "Libre");
});

test("Corte admite ocho inscripciones independientes por representación y no una novena", () => {
  const options = [{ id: "corte", name: "Representación de Corte", committee: "Corte IDH", pair: false, available: true, capacity: 8 }];
  const rows = Array.from({ length: 8 }, (_, i) => ({
    folio: String(i + 1), people: [String(i)], representation: "corte", confirmed: i < 7,
  }));
  const ninth = { folio: "9", people: ["Sol"], representation: null, preferences: [] };
  const partial = catalog({ options, rows: rows.slice(0, 7) });
  assert.equal(partial.remaining("corte"), 1);
  assert.equal(partial.availability(ninth, "corte"), "Libre");
  assert.equal(partial.availability({ ...ninth, people: ["A", "B"] }, "corte"), "Solo individual");
  const full = catalog({ options, rows });
  assert.equal(full.remaining("corte"), 0);
  assert.equal(full.availability(ninth, "corte"), "Reservada");
  assert.deepEqual(full.groups.get("corte idh"), { name: "Corte IDH", total: 8, occupied: 7, reserved: 1, free: 0, people: 8 });
  assert.equal(catalog({ options, rows: rows.map(row => ({ ...row, confirmed: true })) }).availability(ninth, "corte"), "Ocupada");
  assert.equal(catalog({ options, rows: rows.map((row, i) => ({ ...row, cancelled: i === 7 })) }).remaining("corte"), 1);
});

test("Los cuatro roles comparten operación y separan administración y cobros", async () => {
  const { canOperate } = await import("../src/lib/panel/permissions.ts");
  for (const role of ["Tecnología", "Secretaría General", "Finanzas", "Consultorías"]) {
    const finance = ["Finanzas", "Consultorías"].includes(role);
    for (const op of ["reserve", "batch", "confirm", "cancel_assignment", "manual", "manual_faculty", "manual_settings", "tariffs", "waitlist_note", "correct_name"])
      assert.equal(canOperate(role, op), true);
    for (const op of ["participant_approve", "participant_refund", "participant_correction", "faculty_approve",
        "faculty_refund", "faculty_correction", "faculty_codes", "faculty_copy", "faculty_resend", "faculty_overview",
        "cancel", "faculty_cancel"])
      assert.equal(canOperate(role, op), finance);
    for (const op of ["user", "save_settings", "delete_registration"])
      assert.equal(canOperate(role, op), !finance);
    for (const op of ["delegation_open", "faculty_open", "unknown"])
      assert.equal(canOperate(role, op), false);
  }
});

test("La configuración muestra aperturas y restricciones sin exportar los datos bancarios", () => {
  const config = {
    public_name: "Modelo 2028", modalities: { official1: "closed", independent2: "waitlist" },
    delegations: { is_open: false, upcoming: true, starts_on: "2028-05-29", min_age: 11, max_age: null,
      individual_amount: 22000, pair_amount: 43000, max_committee_preferences: 4, max_delegation_preferences: 6 },
    faculty: { is_open: true, consentReady: true, upcoming: false, clabe: "012345678901234567", unit_amount: 20000,
      min_roster_size: 5, min_expansion_size: 2, requirements: { maxReceiptBytes: 1250000 } },
  };
  const table = stagingTable("configuracion", config);
  const values = Object.fromEntries(table.rows.map(row => [row.id, row.cells[2]]));
  assert.equal(values.delegation, "Próximamente");
  assert.equal(values.faculty, "Abierto");
  assert.equal(values.modalities, "2 de 4 restringidas");
  assert.equal(values.receipts, "1.25 MB");
  assert.equal(values.ages, "Desde 11 años");
  assert.ok(!tableCsv(table.columns, table.rows).includes(config.faculty.clabe));
  config.faculty.consentReady = false;
  const blocked = stagingTable("configuracion", config).rows.find(row => row.id === "faculty");
  assert.equal(blocked.cells[2], "Falta versión de consentimiento");
});

test("El alta manual conserva el orden de las preferencias disponibles antes de aplicar los límites", () => {
  const previous = [
    { committee: "Corte IDH", ids: ["victimas", "estado"] },
    { committee: "OMS", ids: ["a", "b", "c"] },
    { committee: "Otro", ids: ["d"] },
  ];
  const options = [
    { committee: "Corte IDH", id: "estado" }, { committee: "Corte IDH", id: "nuevo" },
    ...["c", "b", "a"].map(id => ({ committee: "OMS", id })),
    { committee: "Otro", id: "d" },
  ];
  const limits = { maxCommitteePreferences: 2, maxDelegationPreferences: 2 };
  const both = [...options, { committee: "Corte IDH", id: "victimas" }];
  assert.deepEqual(manualPreferences(previous, ["Corte IDH"], both, limits),
    [{ committee: "Corte IDH", ids: ["victimas"] }]);
  const choices = manualPreferences(previous, ["Corte IDH", "OMS", "Otro"], options, limits);
  assert.deepEqual(choices, [
    { committee: "Corte IDH", ids: ["estado"] },
    { committee: "OMS", ids: ["a", "b"] },
  ]);
  const remaining = options.filter(option => option.committee !== "Corte IDH" && option.id !== "a");
  assert.deepEqual(manualPreferences(previous, ["Otro", "OMS"], remaining, limits), [
    { committee: "OMS", ids: ["b", "c"] },
    { committee: "Otro", ids: ["d"] },
  ]);
  assert.deepEqual(manualPreferences(choices, ["Otro", "OMS"], remaining, limits), [
    { committee: "OMS", ids: ["b"] },
    { committee: "", ids: [] },
  ]);
});

test("Manual submissions retain their key until a definitive response", () => {
  const rejected = { state: "rejected", error: "invalid_receipt" };
  const received = { folio: "folio", waitlisted: false };
  for (const faculty of [false, true]) {
    for (const [status, data] of [
      [429, rejected], [503, rejected], [422, { ...rejected, error: "key_conflict" }],
      [422, { ...rejected, error: "rate_limited" }], [422, { state: "rejected" }],
      [422, { ...rejected, error: " " }], [422, { ...rejected, ...received }],
      [200, { ...received, state: "pending" }], [200, { ...received, error: "key_conflict" }],
    ]) assert.equal(manualOutcome(status, data, false, faculty), "pending");
    for (const data of [rejected, { ...received, state: "rejected" }, { state: "rejected", folio: null }]) {
      assert.equal(manualOutcome(200, data, true, faculty), "pending");
    }
    assert.equal(manualOutcome(409, { error: "key_conflict" }, false, faculty), "conflict");
    assert.equal(manualOutcome(409, { error: "key_conflict" }, true, faculty), "conflict");
    assert.equal(manualOutcome(422, rejected, false, faculty), "rejected");
    assert.equal(manualOutcome(200, { state: "rejected" }, true, faculty), "rejected");
    assert.equal(manualOutcome(201, received, false, faculty), "received");
    assert.equal(manualOutcome(200, { state: "received", ...received }, true, faculty), "received");
  }
  assert.equal(manualOutcome(200, { folio: "folio" }, false, false), "pending");
  assert.equal(manualOutcome(200, { folio: "folio" }, false, true), "received");
});

test("El alta manual respeta las referencias pendientes de la pestaña", () => {
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
  const name = "manual/operador/registros";
  assert.equal(reserveManualSubmission(storage, name, "anterior"), null);
  assert.equal(reserveManualSubmission(storage, name, "nueva"), "anterior");
  assert.equal(entries.get(name), "anterior");
  assert.equal(reserveManualSubmission(storage, "manual/operador/delegaciones", "otra"), null);
});

test("El alta manual requiere que se pueda guardar y leer la referencia", () => {
  const blocked = () => { throw new Error("bloqueado"); };
  const unavailable = { getItem: () => null, setItem: () => {} };
  assert.throws(() => reserveManualSubmission({ getItem: blocked }, "alta", "id"), /bloqueado/);
  assert.throws(() => reserveManualSubmission({ ...unavailable, setItem: blocked }, "alta", "id"), /bloqueado/);
  assert.throws(() => reserveManualSubmission(unavailable, "alta", "id"), /storage_unavailable/);
});

test("El historial conserva las preferencias de lotes anteriores y muestra todos los lugares", () => {
  assert.equal(rankSummary([1, 0, 0]), "Por comité preferido 1 en 1.º, 0 en 2.º, 0 en 3.º");
  assert.match(rankSummary([0, 0, 0, 2, 1]), /2 en 4.º, 1 en 5.º$/);
});

test("El comprobante manual respeta las extensiones exactas y el menor límite", () => {
  const jpeg = manualReceipt({ maxReceiptBytes: 1_000_000, receiptExtensions: ["jpeg"] });
  assert.equal(jpeg.accept, ".jpeg");
  assert.match(jpeg.label, /JPEG.*1 MB/);
  assert.equal(jpeg.validate({ name: "pago.JPEG", size: 1_000_000 }), "");
  for (const name of ["pago.jpg", "pago.pdf", "pago"]) assert.ok(jpeg.validate({ name, size: 1 }));
  assert.ok(jpeg.validate({ name: "pago.jpeg", size: 1_000_001 }));
  const hosted = manualReceipt({ maxReceiptBytes: 10_000_000, receiptExtensions: ["pdf", "png"] });
  assert.equal(hosted.accept, ".pdf,.png");
  assert.equal(hosted.validate({ name: "pago.pdf", size: 4_000_000 }), "");
  assert.ok(hosted.validate({ name: "pago.png", size: 4_000_001 }));
});

test("Los documentos se abren en el sitio público y conservan las URL absolutas", () => {
  const website = "https://example.org/prueba";
  assert.equal(documentUrl("/privacidad/", website), website + "/privacidad/");
  assert.equal(documentUrl("/aviso%20legal/?v=1#datos", website), website + "/aviso%20legal/?v=1#datos");
  assert.equal(documentUrl("/reglamento.pdf", "https://example.org/"), "https://example.org/reglamento.pdf");
  const absolute = "https://docs.example.org/aviso?v=2#datos";
  assert.equal(documentUrl(absolute, website), absolute);
  const international = "https://niñez.example/aviso";
  assert.equal(documentUrl(international, website), international);
  for (const path of [null, "/", "//otro.example", "/\\otro.example", "javascript:alert(1)", "/aviso de privacidad/",
    "/aviso\\legal", "/aviso\tlegal", "https://example.org/aviso legal", "https://example.org/aviso\\legal"]) {
    assert.equal(documentUrl(path, website), null);
  }
});
