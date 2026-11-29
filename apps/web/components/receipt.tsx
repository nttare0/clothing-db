"use client";

import { useEffect, useState } from "react";
import { ShirtIcon } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api, formatRWF, formatDateTime } from "@/lib/api";

export type ReceiptStore = {
  store_name?: string;
  store_address?: string;
  store_phone?: string;
  receipt_footer?: string;
};

export type ReceiptSale = {
  id: string;
  receiptNumber: string;
  completedAt: string;
  cashierName?: string | null;
  customerPhone?: string | null;
  items: { label: string; sku?: string | null; quantity: number; unitPrice: number; lineTotal?: number }[];
  subtotal: number;
  discountTotal: number;
  total: number;
  changeDue: number;
  payments: { method: string; amount: number; reference: string | null }[];
};

const METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  mobile_money: "Mobile Money",
  card: "Card",
  bank_transfer: "Bank transfer",
};

const TOTAL_QTY = (items: ReceiptSale["items"]) => items.reduce((sum, i) => sum + i.quantity, 0);

/**
 * The one receipt — used everywhere a receipt is shown (POS completion screen,
 * sale detail / reprint), so the printout is identical no matter where it was
 * opened. Renders a thermal-receipt card with our house style and a small QR
 * code that reopens this sale's page.
 */
export function ReceiptCard({ sale }: { sale: ReceiptSale }) {
  const [store, setStore] = useState<ReceiptStore>({});
  const [origin, setOrigin] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Defer past hydration — the QR URL needs window.location.origin.
      await Promise.resolve();
      if (cancelled) return;
      api<ReceiptStore>("/settings")
        .then((s) => {
          if (!cancelled) setStore(s);
        })
        .catch(() => {
          /* the receipt still prints fine with the ClothFlow defaults */
        });
      setOrigin(window.location.origin);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const qrValue = origin ? `${origin}/sales/${sale.id}` : null;
  const storeName = store.store_name ?? "ClothFlow Store";

  return (
    <div className="receipt-card mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-[0_24px_50px_-24px_rgb(0_0_0/0.4)] dark:shadow-[0_24px_50px_-24px_rgb(0_0_0/0.8)]">
      {/* header — store identity */}
      <div className="flex flex-col items-center gap-1.5 px-6 pt-6 text-center">
        <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <ShirtIcon className="size-6" aria-hidden />
        </span>
        <p className="text-base font-bold leading-tight tracking-tight">{storeName}</p>
        {store.store_address ? <p className="text-[11px] leading-snug text-muted-foreground">{store.store_address}</p> : null}
        {store.store_phone ? <p className="text-[11px] text-muted-foreground">{store.store_phone}</p> : null}
      </div>

      {/* meta — receipt number is the hero */}
      <div className="flex flex-col items-center gap-0.5 border-b border-dashed border-border px-6 pb-4 pt-3 text-center">
        <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">Receipt</p>
        <p className="font-mono text-[26px] font-bold leading-none tabular-nums tracking-tight">#{sale.receiptNumber}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">{formatDateTime(sale.completedAt)}</p>
        {sale.cashierName || sale.customerPhone ? (
          <p className="text-[11px] text-muted-foreground">
            {sale.cashierName ? `Served by ${sale.cashierName}` : null}
            {sale.cashierName && sale.customerPhone ? " · " : null}
            {sale.customerPhone ? `Customer ${sale.customerPhone}` : null}
          </p>
        ) : null}
      </div>

      {/* items */}
      <ul className="flex flex-col gap-2.5 border-b border-dashed border-border px-6 py-4">
        {sale.items.map((item, i) => {
          const line = item.lineTotal ?? item.quantity * item.unitPrice;
          return (
            <li key={i} className="flex items-start gap-2.5 text-sm leading-snug">
              <span className="mt-0.5 flex h-5 min-w-6 shrink-0 items-center justify-center rounded-md bg-muted px-1 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">
                {item.quantity}×
              </span>
              <span className="min-w-0 flex-1">
                <span className="block">{item.label}</span>
                {item.sku ? <span className="mt-0.5 block break-all font-mono text-[10px] leading-tight text-muted-foreground">{item.sku}</span> : null}
              </span>
              <span className="shrink-0 font-mono text-[13px] tabular-nums">{formatRWF(line)}</span>
            </li>
          );
        })}
      </ul>

      {/* totals */}
      <div className="flex flex-col gap-1.5 border-b border-dashed border-border px-6 py-4">
        <div className="flex items-baseline justify-between text-xs text-muted-foreground">
          <span>Subtotal</span>
          <span className="tabular-nums">{formatRWF(sale.subtotal)}</span>
        </div>
        {sale.discountTotal > 0 ? (
          <div className="flex items-baseline justify-between text-xs text-emerald-700 dark:text-emerald-400">
            <span>Discount</span>
            <span className="tabular-nums">−{formatRWF(sale.discountTotal)}</span>
          </div>
        ) : null}
        <div className="mt-1 flex items-baseline justify-between border-t border-border/70 pt-2.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Total</span>
          <span className="font-mono text-xl font-bold tabular-nums tracking-tight">{formatRWF(sale.total)}</span>
        </div>
        <p className="text-right text-[10px] text-muted-foreground">{TOTAL_QTY(sale.items)} item{TOTAL_QTY(sale.items) === 1 ? "" : "s"}</p>
      </div>

      {/* payments */}
      <div className="flex flex-col gap-1.5 border-b border-dashed border-border px-6 py-4 text-xs">
        {sale.payments.map((payment, i) => (
          <div key={i} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-muted-foreground" title={payment.reference ? `${METHOD_LABELS[payment.method] ?? payment.method} · ${payment.reference}` : undefined}>
              <span className="text-foreground">{METHOD_LABELS[payment.method] ?? payment.method}</span>
              {payment.reference ? <span className="font-mono text-[10px]"> · {payment.reference}</span> : null}
            </span>
            <span className="shrink-0 tabular-nums">{formatRWF(payment.amount)}</span>
          </div>
        ))}
        {sale.changeDue > 0 ? (
          <div className="flex items-baseline justify-between font-semibold">
            <span>Change due</span>
            <span className="tabular-nums">{formatRWF(sale.changeDue)}</span>
          </div>
        ) : null}
      </div>

      {/* footer — QR + thanks */}
      <div className="flex flex-col items-center gap-2 px-6 py-5 text-center">
        {qrValue ? (
          <>
            <QRCodeSVG value={qrValue} size={76} bgColor="#ffffff" fgColor="#111111" level="M" className="rounded-lg border border-border bg-white p-1.5" />
            <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Scan to open this receipt</p>
          </>
        ) : null}
        <p className="font-mono text-[10px] text-muted-foreground">#{sale.receiptNumber}</p>
        <p className="max-w-[26ch] text-[11px] leading-snug text-muted-foreground">{store.receipt_footer ?? "Thank you for shopping with us"}</p>
      </div>
    </div>
  );
}
