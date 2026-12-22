import type { Role } from "./navigation";

export function panelPermissions(role: Role | null) {
  return {
    administration: role === "Tecnología" || role === "Secretaría General",
    finance: role === "Finanzas" || role === "Consultorías",
  };
}

export function canOperate(role: Role, operation: string) {
  const permissions = panelPermissions(role);
  switch (operation) {
    case "user":
    case "faculty_open":
    case "delegation_open":
      return permissions.administration;
    case "faculty_resend":
    case "faculty_overview":
    case "faculty_copy":
    case "faculty_codes":
    case "faculty_approve":
    case "faculty_refund":
    case "faculty_correction":
    case "participant_approve":
    case "participant_refund":
    case "participant_correction":
    case "faculty_cancel":
    case "cancel":
      return permissions.finance;
    case "tariffs":
    case "manual":
    case "manual_faculty":
    case "correct_name":
    case "reserve":
    case "confirm":
    case "batch":
    case "waitlist_note":
      return permissions.administration || permissions.finance;
    default:
      return false;
  }
}
