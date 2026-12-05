// Plain-English rendering for the audit log: who did what, when, and what
// changed — written for store staff, not for engineers. Raw JSON is only
// shown under "Technical details" for support.

import type { LucideIcon } from "lucide-react";
import {
  ShoppingCart,
  Undo2,
  PackagePlus,
  PackageX,
  Package,
  ClipboardCheck,
  SlidersHorizontal,
  FolderPlus,
  Folder,
  FolderMinus,
  Archive,
  Wallet,
  UserPlus,
  UserCog,
  UserX,
  KeyRound,
  LogIn,
  LogOut,
  Settings,
  Download,
  Eraser,
  AlertTriangle,
  BellRing,
  CircleDot,
  Truck,
} from "lucide-react";
import { formatRWF, formatDateTime } from "@/lib/api";
import { areaOfAction, AUDIT_AREA_LABELS, type AuditAreaKey } from "@/lib/audit-areas";

export type AuditRecord = {
  action: string;
  entityType: string;
  entityId: string | null;
  after?: unknown;
  before?: unknown;
};

export type AuditMeta = {
  label: string;
  icon: LucideIcon;
  area: AuditAreaKey;
  areaLabel: string;
  tone: "default" | "good" | "warn" | "danger";
};

// ---------- small value helpers ----------

const WORD_SPLIT = /[._\-\s]+/;

export function humanizeToken(token: string): string {
  const words = token
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(WORD_SPLIT)
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const MONEY_KEY = /(total|amount|cost|price|refund|balance)$/i;
const SENSITIVE_VALUE_KEY = /^(endpoint|p256dh|auth|token|token_hash|tokenHash|password|password_hash|passwordHash|secret|api_key|apiKey|authorization|cookie|vapid_private_key)$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

function looksLikeDate(value: string): boolean {
  return ISO_DATE.test(value);
}

/** Human-friendly scalar for a value, aware of the field it belongs to. */
export function formatFieldValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") {
    if (MONEY_KEY.test(key)) return formatRWF(value);
    return Number.isInteger(value) ? value.toLocaleString("en-US") : String(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return "—";
    // Credential-ish values (device push addresses, keys, tokens) are never
    // shown raw — staff don't need them and they grant access.
    if (/pass(word)?|hash|secret/i.test(key)) return "Hidden";
    if (SENSITIVE_VALUE_KEY.test(key)) {
      return trimmed.length > 6 ? `Hidden (…${trimmed.slice(-6)})` : "Hidden";
    }
    if (MONEY_KEY.test(key) && !Number.isNaN(Number(trimmed))) return formatRWF(Number(trimmed));
    if (looksLikeDate(trimmed)) {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) return formatDateTime(parsed);
    }
    if (key === "allowed_payment_methods" || key === "allowedPaymentMethods") {
      return trimmed;
    }
    // Status/role-like short tokens read better humanized.
    if (!/\s/.test(trimmed) && trimmed.length <= 24 && /^[a-z0-9_.-]+$/i.test(trimmed) && !looksLikeDate(trimmed)) {
      return humanizeToken(trimmed);
    }
    // Long opaque single-word strings (URLs, tokens, keys) are noise in a
    // diff — cap them. Anything with spaces is prose (address, notes) and
    // stays fully readable.
    if (trimmed.length > 60 && !/\s/.test(trimmed)) return `${trimmed.slice(0, 57)}…`;
    return trimmed;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    const printable = value.filter((v) => ["string", "number", "boolean"].includes(typeof v));
    if (printable.length === value.length && value.length <= 6 && value.every((v) => String(v).length <= 24)) {
      return value.map((v) => (typeof v === "string" ? humanizeToken(v) : String(v))).join(", ");
    }
    return `${value.length} items`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "Empty";
    return `${entries.length} detail${entries.length === 1 ? "" : "s"}`;
  }
  return String(value);
}

/** Field label for the diff view, with special cases for known keys. */
export function formatFieldLabel(key: string): string {
  const SPECIAL: Record<string, string> = {
    receiptNumber: "Receipt",
    refundTotal: "Refund",
    discountTotal: "Discount",
    variantCount: "Variants",
    activeUntil: "Access until",
    wasActingAs: "Was acting as",
    targetName: "Staff member",
    targetId: "Staff ID",
    rootId: "Owner ID",
    onHand: "Quantity on hand",
    after: "New quantity",
    refund: "Refund",
    store_name: "Store name",
    store_address: "Store address",
    store_phone: "Store phone",
    receipt_footer: "Receipt footer",
    low_stock_default: "Low-stock threshold",
    allowed_payment_methods: "Payment methods",
    movementId: "Adjustment ID",
    countId: "Count ID",
    saleId: "Sale ID",
    endpoint: "Device push address",
    p256dh: "Subscription key",
    auth: "Subscription secret",
    userAgent: "Device",
    device: "Device",
  };
  if (SPECIAL[key]) return SPECIAL[key];
  if (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(key)) return humanizeToken(key.replace(/_/g, " "));
  // camelCase → "Camel case"
  return humanizeToken(key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/_/g, " "));
}

// ---------- action catalogue ----------

type CatalogEntry = Omit<AuditMeta, "area" | "areaLabel"> & { area: AuditAreaKey };

const CATALOG: Record<string, CatalogEntry> = {
  "sale.complete": { label: "Completed sale", icon: ShoppingCart, area: "sales", tone: "good" },
  "return.process": { label: "Processed return", icon: Undo2, area: "sales", tone: "warn" },

  "stock.receive": { label: "Received stock", icon: PackagePlus, area: "stock", tone: "default" },
  "stock.adjust": { label: "Adjusted stock", icon: SlidersHorizontal, area: "stock", tone: "default" },
  "stock.adjustment_delete": { label: "Deleted stock adjustment", icon: PackageX, area: "stock", tone: "warn" },
  "stock.count": { label: "Stock count", icon: ClipboardCheck, area: "stock", tone: "default" },

  "product.create": { label: "Added product", icon: PackagePlus, area: "catalogue", tone: "good" },
  "product.update": { label: "Edited product", icon: Package, area: "catalogue", tone: "default" },
  "product.deactivate": { label: "Deactivated product", icon: PackageX, area: "catalogue", tone: "warn" },
  "category.create": { label: "Added category", icon: FolderPlus, area: "catalogue", tone: "good" },
  "category.update": { label: "Edited category", icon: Folder, area: "catalogue", tone: "default" },
  "category.archive": { label: "Archived category", icon: Archive, area: "catalogue", tone: "warn" },
  "category.delete": { label: "Deleted category", icon: FolderMinus, area: "catalogue", tone: "danger" },

  "customer.create": { label: "Added customer", icon: UserPlus, area: "people", tone: "good" },
  "customer.update": { label: "Edited customer", icon: UserCog, area: "people", tone: "default" },
  "customer.delete": { label: "Deleted customer", icon: UserX, area: "people", tone: "warn" },
  "supplier.create": { label: "Added supplier", icon: Truck, area: "people", tone: "good" },
  "supplier.update": { label: "Edited supplier", icon: Truck, area: "people", tone: "default" },
  "supplier.delete": { label: "Deleted supplier", icon: Truck, area: "people", tone: "warn" },

  "expense.create": { label: "Recorded expense", icon: Wallet, area: "expenses", tone: "default" },
  "expense.update": { label: "Edited expense", icon: Wallet, area: "expenses", tone: "default" },
  "expense.delete": { label: "Deleted expense", icon: Wallet, area: "expenses", tone: "warn" },

  "staff.create": { label: "Created staff account", icon: UserPlus, area: "staff", tone: "good" },
  "staff.update": { label: "Updated staff account", icon: UserCog, area: "staff", tone: "default" },
  "staff.delete": { label: "Deleted staff account", icon: UserX, area: "staff", tone: "danger" },
  "staff.reset_password": { label: "Reset staff password", icon: KeyRound, area: "staff", tone: "warn" },
  "staff.reset_otp": { label: "Generated password reset OTP", icon: KeyRound, area: "staff", tone: "warn" },
  "staff.impersonate_start": { label: "Signed in as staff member", icon: LogIn, area: "staff", tone: "warn" },
  "staff.impersonate_stop": { label: "Returned to owner account", icon: LogOut, area: "staff", tone: "default" },
  "auth.login": { label: "Signed in", icon: LogIn, area: "staff", tone: "default" },
  "auth.change_password": { label: "Changed own password", icon: KeyRound, area: "staff", tone: "default" },
  "auth.reset_password": { label: "Reset password", icon: KeyRound, area: "staff", tone: "default" },

  "settings.update": { label: "Changed store settings", icon: Settings, area: "settings", tone: "default" },

  "data.export": { label: "Exported store data", icon: Download, area: "system", tone: "warn" },
  "demo.remove": { label: "Removed demo data", icon: Eraser, area: "system", tone: "default" },
  "db.reset_requested": { label: "Requested a full data reset", icon: AlertTriangle, area: "system", tone: "danger" },
  "push.subscribe": { label: "Enabled device notifications", icon: BellRing, area: "system", tone: "default" },
};


export function auditMeta(action: string): AuditMeta {
  const entry = CATALOG[action];
  const area = entry?.area ?? areaOfAction(action);
  const icon = entry?.icon ?? CircleDot;
  const tone = entry?.tone ?? "default";
  const label = entry?.label ?? humanizeToken(action.replace(/\./g, " "));
  return { label, icon, area, areaLabel: AUDIT_AREA_LABELS[area], tone };
}

// ---------- one-line detail summaries ----------

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return null;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : null);
const plural = (n: number, one: string, many?: string) => `${n} ${n === 1 ? one : many ?? `${one}s`}`;

export function auditSummary(row: AuditRecord): string | null {
  const after = asRecord(row.after);
  const before = asRecord(row.before);
  const pick = (r: Record<string, unknown> | null, key: string) => (r ? r[key] : undefined);

  switch (row.action) {
    case "sale.complete": {
      const rn = str(pick(after, "receiptNumber"));
      const total = num(pick(after, "total"));
      if (rn && total !== null) return `${rn} · ${formatRWF(total)}`;
      return rn || null;
    }
    case "return.process": {
      const rn = str(pick(after, "receiptNumber"));
      const refund = num(pick(after, "refundTotal"));
      const parts = [rn || null, refund !== null ? `refund ${formatRWF(refund)}` : null].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    case "stock.receive": {
      const items = num(pick(after, "items"));
      const reason = str(pick(after, "reason"));
      const ref = str(pick(after, "reference"));
      const parts = [
        items !== null ? plural(items, "item") : null,
        reason ? humanizeToken(reason) : null,
        ref ? `Ref ${ref}` : null,
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    case "stock.adjust": {
      const kind = str(pick(after, "kind"));
      const qty = num(pick(after, "quantity"));
      const reason = str(pick(after, "reason"));
      const onHand = num(pick(after, "onHand"));
      const newQty = num(pick(after, "after"));
      const parts = [
        kind ? humanizeToken(kind) : null,
        qty !== null ? plural(qty, "unit") : null,
        onHand !== null && newQty !== null ? `${onHand} → ${newQty}` : null,
        !onHand && !newQty && reason ? reason : null,
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    case "stock.count": {
      const lines = num(pick(after, "lines"));
      const variances = num(pick(after, "variances"));
      const scope = str(pick(after, "scope"));
      const parts = [
        lines !== null ? plural(lines, "line") : null,
        variances !== null ? plural(variances, "variance") : null,
        scope ? humanizeToken(scope) : null,
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    case "stock.adjustment_delete":
      return "Removed an earlier adjustment entry";
    case "product.create": {
      const name = str(pick(after, "name"));
      const variants = num(pick(after, "variantCount"));
      return [name || null, variants !== null ? plural(variants, "variant") : null].filter(Boolean).join(" · ") || null;
    }
    case "category.create":
    case "category.update":
      return str(pick(after, "name")) || null;
    case "category.delete":
      return str(pick(before, "name")) || null;
    case "expense.create":
    case "expense.update": {
      const category = str(pick(after, "category"));
      const amount = num(pick(after, "amount"));
      return [category ? humanizeToken(category) : null, amount !== null ? formatRWF(amount) : null].filter(Boolean).join(" · ") || null;
    }
    case "expense.delete": {
      const category = str(pick(before, "category"));
      const amount = num(pick(before, "amount"));
      return [category ? humanizeToken(category) : null, amount !== null ? formatRWF(amount) : null].filter(Boolean).join(" · ") || null;
    }
    case "customer.create": {
      const name = str(pick(after, "name"));
      const phone = str(pick(after, "phone"));
      return [name || null, phone || null].filter(Boolean).join(" · ") || null;
    }
    case "customer.update":
      return str(pick(after, "name")) || null;
    case "customer.delete":
      return str(pick(before, "name")) || null;
    case "supplier.create":
    case "supplier.update":
      return str(pick(after, "name")) || null;
    case "supplier.delete":
      return str(pick(before, "name")) || null;
    case "staff.create": {
      const name = str(pick(after, "name"));
      const role = str(pick(after, "role"));
      return [name || null, role ? humanizeToken(role) : null].filter(Boolean).join(" · ") || null;
    }
    case "staff.update": {
      const name = str(pick(after, "name"));
      const role = str(pick(after, "role"));
      const status = str(pick(after, "status"));
      return [name || null, role ? humanizeToken(role) : null, status ? humanizeToken(status) : null].filter(Boolean).join(" · ") || null;
    }
    case "staff.delete": {
      const name = str(pick(before, "name"));
      const role = str(pick(before, "role"));
      return [name || null, role ? humanizeToken(role) : null].filter(Boolean).join(" · ") || null;
    }
    case "staff.impersonate_start":
      return str(pick(after, "targetName")) ? `Acting as ${str(pick(after, "targetName"))}` : null;
    case "staff.impersonate_stop":
      return "Back on the owner account";
    case "settings.update": {
      if (!after) return null;
      const keys = Object.keys(after);
      if (keys.length === 0) return null;
      const labels = keys.map(formatFieldLabel);
      const shown = labels.slice(0, 3).join(", ");
      return keys.length > 3 ? `Changed: ${shown} +${keys.length - 3} more` : `Changed: ${shown}`;
    }
    case "data.export": {
      const tables = pick(after, "tables");
      if (Array.isArray(tables) && tables.length > 0) return `${plural(tables.length, "table")} exported`;
      return "Store data exported";
    }
    case "demo.remove":
      return "Demo rows cleared from the store";
    case "db.reset_requested":
      return "A full database reset was requested";
    case "push.subscribe": {
      const device = after ? str(pick(after, "device")) : "";
      return device && device !== "A device"
        ? `${device} was set up to receive alerts`
        : "A device was set up to receive alerts";
    }
    default: {
      if (after) {
        const keys = Object.keys(after);
        if (keys.length) return keys.slice(0, 3).map(formatFieldLabel).join(", ");
      }
      return null;
    }
  }
}

/** Fallback line when there is no structured detail: the entity itself. */
export function auditEntityLine(entityType: string): string {
  return humanizeToken(entityType.replace(/_/g, " "));
}

// ---------- before → after diff ----------

export type FieldChange = { key: string; label: string; from: unknown; to: unknown };

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type DiffResult =
  | { kind: "changes"; changes: FieldChange[] }
  | { kind: "created"; values: { key: string; label: string; value: unknown }[] }
  | { kind: "removed"; values: { key: string; label: string; value: unknown }[] }
  | { kind: "none" }
  | { kind: "unstructured" };

export function diffAudit(before: unknown, after: unknown): DiffResult {
  const b = asRecord(before);
  const a = asRecord(after);
  if (!b && !a) {
    if (before === null && after === null) return { kind: "none" };
    return { kind: "unstructured" };
  }
  if (!b && a) {
    return {
      kind: "created",
      values: Object.entries(a).map(([key, value]) => ({ key, label: formatFieldLabel(key), value })),
    };
  }
  if (b && !a) {
    return {
      kind: "removed",
      values: Object.entries(b).map(([key, value]) => ({ key, label: formatFieldLabel(key), value })),
    };
  }
  const keys = new Set([...Object.keys(b!), ...Object.keys(a!)]);
  const changes: FieldChange[] = [];
  for (const key of keys) {
    if (!deepEqual(b![key], a![key])) {
      changes.push({ key, label: formatFieldLabel(key), from: b![key], to: a![key] });
    }
  }
  return changes.length ? { kind: "changes", changes } : { kind: "none" };
}
