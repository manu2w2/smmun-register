export const sections = [
  ["resumen", "Resumen", "Operación"],
  ["registros", "Registros", "Operación"],
  ["delegaciones", "Delegaciones oficiales", "Operación"],
  ["finanzas", "Finanzas", "Operación"],
  ["emergencias", "Emergencias", "Operación"],
  ["asignaciones", "Asignaciones", "Operación"],
  ["espera", "Lista de espera", "Operación"],
  ["catalogo", "Catálogo", "Consulta"],
  ["auditoria", "Auditoría", "Consulta"],
  ["configuracion", "Configuración", "Administración"],
  ["usuarios", "Usuarios y permisos", "Administración"],
] as const;
export type Section = (typeof sections)[number][0];
export const roles = [
  "Tecnología",
  "Secretaría General",
  "Finanzas",
  "Consultorías",
] as const;
export type Role = (typeof roles)[number];
