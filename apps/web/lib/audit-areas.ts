// Shared between the server (audit-logs list filter) and the client
// (audit display helpers). No imports — safe for both bundles.
//
// Every audit action belongs to exactly one "area" so the UI can group
// events into chips a non-technical reader understands ("Sales", "Stock"…).

export const AUDIT_AREA_PREFIXES = {
  sales: ["sale.", "return."],
  stock: ["stock."],
  catalogue: ["product.", "category."],
  people: ["customer.", "supplier."],
  expenses: ["expense."],
  staff: ["staff.", "auth."],
  settings: ["settings."],
  system: ["data.", "demo.", "db.", "push."],
} as const;

export type AuditAreaKey = keyof typeof AUDIT_AREA_PREFIXES;
export const AUDIT_AREA_KEYS = Object.keys(AUDIT_AREA_PREFIXES) as AuditAreaKey[];

export const AUDIT_AREA_LABELS: Record<AuditAreaKey, string> = {
  sales: "Sales",
  stock: "Stock",
  catalogue: "Catalogue",
  people: "People",
  expenses: "Expenses",
  staff: "Staff & security",
  settings: "Settings",
  system: "System",
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Case-insensitive anchored regex matching actions in an area (for Postgres ~*). */
export function auditAreaRegex(area: AuditAreaKey): string {
  return `^(?:${AUDIT_AREA_PREFIXES[area].map(escapeRegex).join("|")})`;
}

export function areaOfAction(action: string): AuditAreaKey {
  for (const key of AUDIT_AREA_KEYS) {
    if (AUDIT_AREA_PREFIXES[key].some((p) => action.startsWith(p))) return key;
  }
  return "system";
}
