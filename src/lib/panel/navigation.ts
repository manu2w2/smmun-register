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
