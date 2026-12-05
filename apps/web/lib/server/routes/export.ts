import { Hono } from "hono";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { sql } from "../db";
import { audit, fail, requireAuth } from "../http";

// Owner-only full data export ("download everything / selected tables").
// Supports structured, human-readable JSON (default) and a formatted PDF business document.
// Sessions, password hashes and reset codes are never exported.
export const exportRoutes = new Hono();

const PAGE = 1000;

const EXPORT_TABLES: Record<
  string,
  { label: string; select: string; key: "id" | "key" | "variant_id" }
> = {
  sales: { label: "Sales & Receipts", select: "*", key: "id" },
  sale_items: { label: "Sale Lines", select: "*", key: "id" },
  payments: { label: "Payments", select: "*", key: "id" },
  returns: { label: "Returns", select: "*", key: "id" },
  return_items: { label: "Return Lines", select: "*", key: "id" },
  purchases: { label: "Purchases", select: "*", key: "id" },
  purchase_items: { label: "Purchase Lines", select: "*", key: "id" },
  products: { label: "Products", select: "*", key: "id" },
  product_variants: { label: "Product Variants (SKU / Size / Price)", select: "*", key: "id" },
  categories: { label: "Categories", select: "*", key: "id" },
  inventory_balances: { label: "Inventory Balances", select: "*", key: "variant_id" },
  stock_movements: { label: "Stock Ledger", select: "*", key: "id" },
  stock_counts: { label: "Stock Counts", select: "*", key: "id" },
  stock_count_items: { label: "Stock Count Lines", select: "*", key: "id" },
  customers: { label: "Customers", select: "*", key: "id" },
  suppliers: { label: "Suppliers", select: "*", key: "id" },
  expenses: { label: "Expenses", select: "*", key: "id" },
  notifications: { label: "Notifications", select: "*", key: "id" },
  audit_logs: { label: "Audit Log", select: "*", key: "id" },
  settings: { label: "Store Settings", select: "*", key: "key" },
  users: {
    label: "Staff Accounts",
    select:
      "id, name, email, username, role, status, last_sign_in_at, created_at, updated_at, active_until, password_changed_at",
    key: "id",
  },
};

const EXCLUDED_NOTE = "Sessions, password hashes and reset codes are never exported.";

async function fetchTableRows(
  name: string,
  spec: { select: string; key: "id" | "key" | "variant_id" },
): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  let last: string | null = null;
  for (;;) {
    const rows = (
      last === null
        ? await sql.unsafe(`SELECT ${spec.select} FROM ${name} ORDER BY ${spec.key} ASC LIMIT ${PAGE}`)
        : await sql.unsafe(
            `SELECT ${spec.select} FROM ${name} WHERE ${spec.key} > $1 ORDER BY ${spec.key} ASC LIMIT ${PAGE}`,
            [last],
          )
    ) as Record<string, unknown>[];
    if (rows.length === 0) break;
    all.push(...rows);
    if (rows.length < PAGE) break;
    last = String(rows[rows.length - 1]![spec.key]);
  }
  return all;
}

async function getStoreName(): Promise<string> {
  try {
    const rows = await sql<{ value: unknown }[]>`
      SELECT value FROM settings WHERE key = 'store_name' LIMIT 1
    `;
    const val = rows[0]?.value;
    if (typeof val === "string" && val.trim()) return val.trim();
  } catch {
    // fallback
  }
  return "ClothFlow Store";
}

function formatHeader(col: string): string {
  return col
    .replace(/_/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function formatCell(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (val instanceof Date) return val.toISOString().replace("T", " ").slice(0, 19);
  if (typeof val === "object") {
    const s = JSON.stringify(val);
    return s.length > 80 ? `${s.slice(0, 77)}...` : s;
  }
  const s = String(val);
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
}

function buildPdfDocument(params: {
  storeName: string;
  exportedAt: string;
  exportedBy: string;
  tableNames: string[];
  data: Record<string, Record<string, unknown>[]>;
}): ArrayBuffer {
  const { storeName, exportedAt, exportedBy, tableNames, data } = params;
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Cover / Header banner
  doc.setFillColor(24, 35, 68);
  doc.rect(0, 0, pageWidth, 84, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text(storeName, 36, 36);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("Store Data Export — Business Document", 36, 56);
  doc.setFontSize(9);
  doc.text(`Generated: ${exportedAt.replace("T", " ").slice(0, 19)} UTC   |   Exported by: ${exportedBy}`, 36, 72);

  // Summary section
  doc.setTextColor(20, 20, 20);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Export Summary", 36, 112);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(90, 90, 90);
  doc.text(EXCLUDED_NOTE, 36, 127);

  const summaryRows = tableNames.map((name) => [
    EXPORT_TABLES[name]!.label,
    name,
    String(data[name]?.length ?? 0),
  ]);

  autoTable(doc, {
    startY: 138,
    head: [["Dataset", "Table", "Records"]],
    body: summaryRows,
    theme: "grid",
    headStyles: { fillColor: [49, 87, 213], textColor: 255, fontStyle: "bold", fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: 30 },
    columnStyles: { 2: { halign: "right", cellWidth: 70 } },
    margin: { left: 36, right: 36 },
  });

  // Individual dataset sections
  for (const name of tableNames) {
    const rows = data[name] ?? [];
    const label = EXPORT_TABLES[name]!.label;

    doc.addPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(24, 35, 68);
    doc.text(`${label} (${rows.length} ${rows.length === 1 ? "record" : "records"})`, 36, 40);

    if (rows.length === 0) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(10);
      doc.setTextColor(110, 110, 110);
      doc.text("No records in this dataset.", 36, 62);
      continue;
    }

    const cols = Object.keys(rows[0]!);
    const head = [cols.map(formatHeader)];
    const body = rows.map((r) => cols.map((c) => formatCell(r[c])));

    autoTable(doc, {
      startY: 54,
      head,
      body,
      theme: "striped",
      headStyles: { fillColor: [49, 87, 213], textColor: 255, fontStyle: "bold", fontSize: 8 },
      bodyStyles: { fontSize: 7.5, textColor: 30, cellPadding: 3 },
      alternateRowStyles: { fillColor: [246, 248, 252] },
      margin: { left: 36, right: 36, top: 40, bottom: 36 },
      styles: { overflow: "linebreak" },
    });
  }

  // Page numbers in footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    doc.text(`${storeName} — Confidential`, 36, pageHeight - 16);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 36, pageHeight - 16, { align: "right" });
  }

  return doc.output("arraybuffer");
}

exportRoutes.get("/", requireAuth, async (c) => {
  const actor = c.get("user");
  if (actor.role !== "owner") {
    return fail(c, 403, "FORBIDDEN", "Only the owner can download the store data.");
  }

  const url = new URL(c.req.url);
  const format = (url.searchParams.get("format") ?? "json").toLowerCase();
  if (format !== "json" && format !== "pdf") {
    return fail(c, 400, "INVALID_FORMAT", "Format must be 'json' or 'pdf'.");
  }

  const requested = (url.searchParams.get("tables") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const tableNames = requested.length > 0 ? requested : Object.keys(EXPORT_TABLES);
  const unknown = tableNames.filter((t) => !(t in EXPORT_TABLES));
  if (unknown.length > 0) {
    return fail(c, 400, "UNKNOWN_TABLE", `Don't know how to export: ${unknown.join(", ")}`);
  }

  await audit(actor.id, "data.export", "system", null, {
    after: { tables: tableNames, format },
    requestId: c.get("requestId"),
  });

  const exportedAt = new Date().toISOString();
  const stamp = exportedAt.replace(/[:.]/g, "-").slice(0, 16);
  const storeName = await getStoreName();

  const data: Record<string, Record<string, unknown>[]> = {};
  const rowCounts: Record<string, number> = {};
  for (const name of tableNames) {
    const rows = await fetchTableRows(name, EXPORT_TABLES[name]!);
    data[name] = rows;
    rowCounts[name] = rows.length;
  }

  if (format === "pdf") {
    const pdfBuffer = buildPdfDocument({
      storeName,
      exportedAt,
      exportedBy: `${actor.name} (${actor.email})`,
      tableNames,
      data,
    });
    return new Response(pdfBuffer, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="clothflow-export-${stamp}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const structuredJson = JSON.stringify(
    {
      format: "clothflow-export",
      version: 2,
      storeName,
      exportedAt,
      exportedBy: {
        id: actor.id,
        name: actor.name,
        email: actor.email,
      },
      note: EXCLUDED_NOTE,
      summary: {
        datasetCount: tableNames.length,
        rowCounts,
      },
      tables: data,
    },
    null,
    2,
  );

  return new Response(structuredJson, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="clothflow-export-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
