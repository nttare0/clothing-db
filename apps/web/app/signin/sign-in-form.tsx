"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EyeIcon, EyeOffIcon, ShirtIcon } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const LOCK_STORAGE_KEY = "clothflow_signin_lock";
const lockKeyFor = (value: string) => value.trim().toLowerCase();
const storage = () => (typeof window === "undefined" ? null : window.localStorage);

export function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const nextParam = params.get("next") ?? "/dashboard";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard";

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockedId, setLockedId] = useState<string | null>(null);
  const [lockRemaining, setLockRemaining] = useState(0);
  // The lock belongs to the account it was issued for — typing a different
  // identifier unlocks the form (the server checks each account independently).
  const lockActive = lockedUntil !== null && lockedId === lockKeyFor(identifier);

  // Re-arm a server lock that is still running (e.g. after a page reload),
  // so reloading is not a way to slip past the pause.
  useEffect(() => {
    try {
      const store = storage();
      const raw = store?.getItem(LOCK_STORAGE_KEY);
      if (!store || !raw) return;
      const rec = JSON.parse(raw) as { id?: unknown; until?: unknown };
      if (typeof rec.id === "string" && typeof rec.until === "number" && rec.until > Date.now()) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring persisted external state on mount
        setIdentifier(rec.id);
        setLockedId(rec.id);
        setLockedUntil(rec.until);
      } else {
        store.removeItem(LOCK_STORAGE_KEY);
      }
    } catch {
      try {
        storage()?.removeItem(LOCK_STORAGE_KEY);
      } catch {
        /* storage unavailable — the server still enforces the lock */
      }
    }
  }, []);

  useEffect(() => {
    if (lockedUntil === null) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setLockRemaining(remaining);
      if (remaining === 0) {
        setLockedUntil(null);
        setLockedId(null);
        try {
          storage()?.removeItem(LOCK_STORAGE_KEY);
        } catch {
          /* storage unavailable */
        }
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [lockedUntil]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await api("/auth/signin", { method: "POST", body: { identifier, password } });
      try {
        storage()?.removeItem(LOCK_STORAGE_KEY);
      } catch {
        /* storage unavailable */
      }
      router.replace(next);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "LOCKED") {
          const seconds = err.retryAfter ?? 60;
          const id = lockKeyFor(identifier);
          const until = Date.now() + seconds * 1000;
          setLockedUntil(until);
          setLockedId(id);
          try {
            storage()?.setItem(LOCK_STORAGE_KEY, JSON.stringify({ id, until }));
          } catch {
            /* storage unavailable — the server still enforces the lock */
          }
          // No error box during the countdown — the button already shows the timer.
        } else if (err.code === "RATE_LIMITED") {
          setError("Too many tries. Wait a few minutes.");
        } else if (err.code === "INVALID_CREDENTIALS") {
          const left = err.attemptsLeft;
          setError(
            left != null && left > 0
              ? `Wrong email or password — ${left} ${left === 1 ? "try" : "tries"} left.`
              : "Wrong email or password.",
          );
        } else if (err.code === "VALIDATION") {
          setError("Enter your email/username and password.");
        } else {
          setError(err.message || "Something went wrong. Try again.");
        }
      } else {
        setError("Can't reach the server. Check your connection.");
      }
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-4 py-10">
      <div className="flex items-center gap-2.5">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <ShirtIcon className="size-6" aria-hidden />
        </span>
        <div className="leading-tight">
          <p className="text-lg font-semibold tracking-tight">ClothFlow</p>
          <p className="text-xs text-muted-foreground">One store. Clear stock.</p>
        </div>
      </div>

      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl"><h1 className="text-xl">Sign in</h1></CardTitle>
          <CardDescription>Use your staff account to open the store workspace.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate={false}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="identifier">Email or username</Label>
              <Input
                id="identifier"
                name="identifier"
                autoComplete="username"
                autoFocus
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="name@example.com or username"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOffIcon className="size-5" aria-hidden /> : <EyeIcon className="size-5" aria-hidden />}
                </button>
              </div>
            </div>

            {error && !lockActive ? (
              <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                <p>{error}</p>
              </div>
            ) : null}

            <Button type="submit" size="lg" disabled={pending || lockActive} className="w-full tabular-nums">
              {lockActive ? `Locked (${lockRemaining}s)` : pending ? "Signing in…" : "Sign in"}
            </Button>

            <a
              href="/forgot-password"
              className="text-center text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              Forgot your password?
            </a>
          </form>
        </CardContent>
      </Card>

      <p className="max-w-sm text-center text-xs text-muted-foreground">
        ClothFlow is a private system for store staff. Accounts are created by the store owner.
      </p>
    </main>
  );
}


