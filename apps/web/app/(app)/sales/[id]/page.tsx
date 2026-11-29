"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PrinterIcon, ArrowLeftIcon, Undo2Icon } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorAlert } from "@/components/state";
import { ReceiptCard } from "@/components/receipt";

type SaleDetail = {
  id: string;
  receiptNumber: string;
  completedAt: string;
  cashierName: string | null;
  subtotal: number;
  discountTotal: number;
  total: number;
  changeDue: number;
  customerPhone: string | null;
  items: {
    id: string;
    productId: string;
    label: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
  payments: { method: string; amount: number; reference: string | null }[];
  changeLines?: { method: string; amount: number }[];
};

export default function SaleDetailPage() {
  const params = useParams<{ id: string }>();
  const [sale, setSale] = useState<SaleDetail | null>(null);
  const [canReturn, setCanReturn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api<SaleDetail>(`/sales/${params.id}`)
      .then(setSale)
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : "We couldn't load this sale. Check your internet connection and try again."))
      .finally(() => setLoading(false));
  }, [params.id]);

  useEffect(() => {
    api<{ role?: string }>("/auth/me")
      .then((m) => setCanReturn(["owner", "manager", "cashier"].includes(m.role ?? "")))
      .catch(() => setCanReturn(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <Link href="/sales" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground print:hidden">
          <ArrowLeftIcon className="size-4" aria-hidden /> Back to sales
        </Link>
        <ErrorAlert message={error} onRetry={load} />
      </div>
    );
  }

  if (loading || !sale) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="receipt-page mx-auto flex w-full max-w-md flex-col gap-4 p-4 pt-6 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/sales" className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" aria-hidden /> Sales
        </Link>
        <div className="flex items-center gap-2">
          <Badge variant="success">Completed</Badge>
          {canReturn ? (
            <Link href={`/returns/new?sale=${sale.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm font-medium hover:bg-muted">
              <Undo2Icon className="size-4" aria-hidden /> Start return
            </Link>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <PrinterIcon aria-hidden /> Reprint
          </Button>
        </div>
      </div>

      <ReceiptCard sale={sale} />
    </div>
  );
}

