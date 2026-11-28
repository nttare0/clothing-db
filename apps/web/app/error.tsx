"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { RefreshCwIcon, HomeIcon } from "lucide-react";
import { errorReference, isChunkError, reloadOnceForChunkError } from "@/lib/error-reference";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const chunk = isChunkError(error);
  const reference = errorReference(error);
  // Production strips server-side messages down to a safe generic string, so this is safe to show.
  const message = error?.message?.trim() || "Unknown error";

  useEffect(() => {
    console.error("Route error boundary:", error);
    reloadOnceForChunkError(error);
  }, [error]);

  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <Image
        src="/illustrations/something-wrong.png"
        alt="A tangled spool of blue thread with a sewing needle and an unstitched button"
        width={880}
        height={480}
        priority
        className="w-full max-w-xs rounded-2xl object-cover sm:max-w-sm"
      />
      <div className="flex w-full max-w-md flex-col items-center gap-2">
        <h1 className="text-xl font-semibold tracking-tight">
          {chunk ? "ClothFlow was just updated" : "Oh dear — something went wrong"}
        </h1>
        {chunk ? (
          <p className="text-sm text-muted-foreground">
            A new version was deployed while this page was open. Reloading gets you the latest screens — your work is not lost.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Don&apos;t worry — your other screens are unaffected, and nothing was saved twice.</p>
            <details className="w-full rounded-lg border border-border bg-muted/40 px-3 py-2 text-left">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                Details for the store administrator
              </summary>
              <p className="mt-1.5 break-words font-mono text-[11px] leading-relaxed text-destructive">{message}</p>
            </details>
            <p className="text-[11px] text-muted-foreground">
              Keeps happening? Show your store administrator this reference:{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{reference}</code>
            </p>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {chunk ? (
          <button type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <RefreshCwIcon className="size-4" aria-hidden /> Reload now
          </button>
        ) : (
          <button type="button"
            onClick={reset}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <RefreshCwIcon className="size-4" aria-hidden /> Try again
          </button>
        )}
        <Link
          href="/"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted"
        >
          <HomeIcon className="size-4" aria-hidden /> Dashboard
        </Link>
      </div>
    </main>
  );
}
