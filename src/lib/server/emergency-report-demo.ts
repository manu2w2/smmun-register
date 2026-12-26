import type { EmergencyRow } from "../panel/emergency-report";

const example: EmergencyRow = {
  name: "Alma Vega",
  delegation: "Instituto Norte",
  committee: "CSNU",
  emergencyName: "Julia Vega",
  emergencyRelation: "Madre",
  emergencyPhone: "0999000000",
  specificNeeds: null,
  allergies: "Cacahuate",
  accessibility: "Ninguna",
  medical: "Ninguna",
  phone: "+52 999 000 0001",
  email: "alma@example.test",
  level: "Preparatoria/bachillerato",
};

export const demoEmergencyRows: EmergencyRow[] = [
  example,
  { ...example, name: "Leo Prado", phone: "+52 999 000 0002", email: "leo@example.test",
    emergencyName: "Luis Prado", emergencyRelation: "Padre", emergencyPhone: "0999000003", allergies: "Ninguna" },
  { ...example, name: "Inés Ríos", delegation: "Independiente", committee: null,
    phone: "+52 999 000 0004", email: "ines@example.test", emergencyName: "Eva Ríos",
    emergencyRelation: "Tía", emergencyPhone: "0999000005", allergies: "Ninguna" },
];
