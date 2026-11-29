"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRightIcon, ScrollTextIcon, ArrowRightIcon } from "lucide-react";
import { api, ApiError, formatDateTime } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorAlert, EmptyState } from "@/components/state";
import { RoleGate } from "@/components/role-gate";
import { SearchInput } from "@/components/search-input";
import { AUDIT_AREA_KEYS, AUDIT_AREA_LABELS, type AuditAreaKey } from "@/lib/audit-areas";
import {
  auditEntityLine,
  auditMeta,
  auditSummary,
  diffAudit,
  formatFieldValue,
  type DiffResult,
} from "@/lib/audit-format";
import { cn } from "@/lib/utils";

type AuditRow = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string | null;
  requestId: string | null;
  after?: unknown;
};

type AuditDetail = AuditRow & {
  before_data: unknown;
  after_data: unknown;
};

const PAGE_SIZE = 30;

const TONE_CLASSES: Record<string, string> = {
  default: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  good: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  warn: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  danger: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
};

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const dayLabel = (() => {
  const fmt = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (iso: string) => {
    const d = new Date(iso);
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (dayKey(iso) === dayKey(now.toISOString())) return "Today";
    if (dayKey(iso) === dayKey(yesterday.toISOString())) return "Yesterday";
    return fmt.format(d);
  };
})();

const timeLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export default function AuditLogsPage() {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState<"all" | AuditAreaKey>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: AuditRow[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AuditDetail | null>(null);
  const [detailRow, setDetailRow] = useState<AuditRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const filtersActive = query.trim() !== "" || from !== "" || to !== "" || area !== "all";

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    const q = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (query.trim()) q.set("search", query.trim());
    if (area !== "all") q.set("area", area);
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    api<{ items: AuditRow[]; total: number }>(`/audit-logs?${q.toString()}`)
      .then(setData)
      .catch((err: unknown) =>
        setError(err instanceof ApiError ? err.message : "We couldn't load the audit log. Check your internet connection and try again."),
      )
      .finally(() => setLoading(false));
  }, [query, area, from, to, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  async function openDetail(row: AuditRow) {
    setDetailRow(row);
    setDetail(null);
    setDetailLoading(true);
    try {
      const r = await api<AuditDetail>(`/audit-logs/${row.id}`);
      setDetail(r);
    } catch {
      setDetail({ ...row, before_data: null, after_data: row.after ?? null });
    } finally {
      setDetailLoading(false);
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: AuditRow[] }[] = [];
    for (const row of data?.items ?? []) {
      const key = dayKey(row.createdAt);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(row);
      else out.push({ key, label: dayLabel(row.createdAt), items: [row] });
    }
    return out;
  }, [data]);

  return (
    <RoleGate allow={["owner"]}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl"><ScrollTextIcon className="size-6" aria-hidden /> Audit log</h1>
          <p className="text-sm text-muted-foreground">Who did what in your store — every sensitive action, in plain English.</p>
        </div>

        {/* Area filter chips */}
        <div className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          <div className="flex w-max gap-2" role="group" aria-label="Filter by area">
            {(["all", ...AUDIT_AREA_KEYS] as const).map((key) => {
              const active = area === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => { setArea(key); setPage(1); }}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {key === "all" ? "All activity" : AUDIT_AREA_LABELS[key]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <SearchInput
            className="flex-1"
            ariaLabel="Search audit log"
            placeholder="Search staff name or action…"
            value={query}
            onChange={(v) => { setQuery(v); setPage(1); }}
          />
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="From date" className="w-auto" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
            <span className="text-xs text-muted-foreground">to</span>
            <Input type="date" aria-label="To date" className="w-auto" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
          </div>
        </div>

        {error ? <ErrorAlert message={error} onRetry={load} /> : null}

        {loading ? (
          <Card><CardContent className="flex flex-col gap-2 pt-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</CardContent></Card>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            title={filtersActive ? "No matching events" : "Nothing here yet"}
            description={filtersActive ? "Try clearing the search, dates or the area filter above." : "Sensitive actions — sales, stock, price changes, staff edits — will appear here as the store is used."}
          />
        ) : data ? (
          <Card className="overflow-hidden p-0">
            <div className="flex flex-col">
              {groups.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <div className="flex items-center gap-2 border-b border-border bg-muted/60 px-4 py-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</span>
                    <span className="text-[11px] tabular-nums text-muted-foreground/70">· {group.items.length}</span>
                  </div>
                  <ul className="divide-y divide-border/70">
                    {group.items.map((row) => {
                      const meta = auditMeta(row.action);
                      const Icon = meta.icon;
                      const summary = auditSummary(row) ?? auditEntityLine(row.entityType);
                      return (
                        <li key={row.id}>
                          <button
                            type="button"
                            onClick={() => openDetail(row)}
                            className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/50 focus-visible:outline-none sm:px-4"
                          >
                            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", TONE_CLASSES[meta.tone])} aria-hidden>
                              <Icon className="size-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-medium leading-snug">{meta.label}</span>
                              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                <span className="text-foreground/80">{row.actorName ?? "System"}</span>
                                <span aria-hidden> · </span>{summary}
                              </span>
                            </span>
                            <span className="flex shrink-0 flex-col items-end gap-1">
                              <span className="text-xs tabular-nums text-muted-foreground">{timeLabel(row.createdAt)}</span>
                              <ChevronRightIcon className="size-4 text-muted-foreground/60" aria-hidden />
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-border p-3 text-sm">
              <span className="text-muted-foreground">{data.total} event{data.total === 1 ? "" : "s"}</span>
              <div className="flex items-center gap-2">
                <button type="button" className="rounded-md border border-border px-2 py-1 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <span className="tabular-nums text-muted-foreground">{page} / {totalPages}</span>
                <button type="button" className="rounded-md border border-border px-2 py-1 disabled:opacity-40" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          </Card>
        ) : null}

        <Dialog open={detailLoading || detail !== null || detailRow !== null} onOpenChange={(open) => { if (!open) { setDetail(null); setDetailRow(null); } }}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
            {detailRow ? (() => {
              const meta = auditMeta(detailRow.action);
              const Icon = meta.icon;
              const summaryRow = detail
                ? { action: detail.action, entityType: detail.entityType, entityId: detail.entityId ?? null, after: detail.after_data, before: detail.before_data }
                : detailRow;
              const summary = auditSummary(summaryRow) ?? auditEntityLine(detailRow.entityType);
              return (
                <>
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2.5 text-base">
                      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", TONE_CLASSES[meta.tone])} aria-hidden>
                        <Icon className="size-4" />
                      </span>
                      {meta.label}
                    </DialogTitle>
                    <DialogDescription>
                      {(detail?.actorName ?? detailRow.actorName ?? "System")} · {formatDateTime(detail?.createdAt ?? detailRow.createdAt)}
                    </DialogDescription>
                  </DialogHeader>

                  {summary ? <p className="-mt-1 text-sm text-muted-foreground">{summary}</p> : null}

                  {detailLoading ? (
                    <Skeleton className="h-40 w-full" />
                  ) : detail ? (
                    <div className="grid gap-3">
                      <DiffSection diff={diffAudit(detail.before_data, detail.after_data)} />
                      <details className="group rounded-lg border border-border/70 bg-muted/20 text-xs">
                        <summary className="cursor-pointer select-none px-3 py-2 font-medium text-muted-foreground transition-colors hover:text-foreground">
                          Technical details (for support)
                        </summary>
                        <div className="grid gap-2 border-t border-border/60 px-3 py-2">
                          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                            <dt className="font-semibold">Raw action</dt><dd className="font-mono">{detail.action}</dd>
                            <dt className="font-semibold">Entity</dt><dd className="font-mono">{detail.entityType}{detail.entityId ? ` · ${detail.entityId}` : ""}</dd>
                            {detail.requestId ? (<><dt className="font-semibold">Request ID</dt><dd className="break-all font-mono">{detail.requestId}</dd></>) : null}
                          </dl>
                          {([["Before", detail.before_data], ["After", detail.after_data]] as const).map(([label, value]) => (
                            <div key={label}>
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
                              <pre className="max-h-44 overflow-auto rounded-md border border-border/60 bg-background p-2 text-[10px] leading-relaxed">
                                {value === null || value === undefined ? "—" : JSON.stringify(value, null, 2)}
                              </pre>
                            </div>
                          ))}
                        </div>
                      </details>
                    </div>
                  ) : null}
                </>
              );
            })() : null}
          </DialogContent>
        </Dialog>
      </div>
    </RoleGate>
  );
}

// ---------- diff rendering ----------

function DiffSection({ diff }: { diff: DiffResult }) {
  if (diff.kind === "none") {
    return (
      <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
        Nothing about the stored record changed — this event only records that it happened, who did it, and when.
      </p>
    );
  }
  if (diff.kind === "unstructured") {
    return (
      <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
        The details of this event aren&apos;t in a structured format — see Technical details below.
      </p>
    );
  }
  if (diff.kind === "created") {
    return (
      <div className="grid gap-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Details recorded</p>
        <ValueList values={diff.values} />
      </div>
    );
  }
  if (diff.kind === "removed") {
    return (
      <div className="grid gap-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">What was removed</p>
        <ValueList values={diff.values} dim />
      </div>
    );
  }
  return (
    <div className="grid gap-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">What changed ({diff.changes.length})</p>
      <div className="grid gap-2">
        {diff.changes.map((change) => (
          <div key={change.key} className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
            <p className="text-[11px] font-semibold text-muted-foreground">{change.label}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <span className="text-muted-foreground line-through decoration-muted-foreground/50">
                {formatFieldValue(change.key, change.from)}
              </span>
              <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="font-medium text-foreground">{formatFieldValue(change.key, change.to)}</span>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ValueList({ values, dim = false }: { values: { key: string; label: string; value: unknown }[]; dim?: boolean }) {
  return (
    <dl className="grid gap-1.5">
      {values.map(({ key, label, value }) => (
        <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2">
          <dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt>
          <dd className={cn("text-sm", dim ? "text-muted-foreground" : "font-medium text-foreground")}>
            {formatFieldValue(key, value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
