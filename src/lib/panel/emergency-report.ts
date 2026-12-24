export type EmergencyRow = {
  name: string;
  committee: string | null;
  delegation: string;
  emergencyName: string | null;
  emergencyRelation: string | null;
  emergencyPhone: string | null;
  specificNeeds: string | null;
  allergies: string | null;
  accessibility: string | null;
  medical: string | null;
  phone: string | null;
  email: string | null;
  level: string | null;
};

export const unassignedCommittee = "Sin comité asignado";
export const emergencyColumns = [
  ["name", "Participante", 28],
  ["committee", "Comité", 24],
  ["delegation", "Delegación", 28],
  ["emergencyPhone", "Teléfono de emergencia", 24],
  ["emergencyName", "Contacto de emergencia", 26],
  ["emergencyRelation", "Parentesco o relación", 22],
  ["specificNeeds", "Necesidades específicas", 38],
  ["allergies", "Alergias y restricciones alimentarias", 36],
  ["accessibility", "Necesidades de accesibilidad", 35],
  ["medical", "Observaciones médicas", 38],
  ["phone", "Teléfono del participante", 24],
  ["email", "Correo del participante", 32],
  ["level", "Nivel escolar", 24],
] as const satisfies ReadonlyArray<readonly [keyof EmergencyRow, string, number]>;

export function committeeFilterValue(committee: EmergencyRow["committee"]) {
  return committee === null ? "sin-asignar" : "comite:" + committee;
}

export function filterEmergencyRows(rows: EmergencyRow[], committee: string, delegation: string) {
  return rows.filter(row =>
    (!committee || committeeFilterValue(row.committee) === committee) &&
    (!delegation || row.delegation === delegation));
}

export function emergencyCell(row: EmergencyRow, field: keyof EmergencyRow) {
  return row[field] ?? (field === "committee" ? unassignedCommittee : "");
}
