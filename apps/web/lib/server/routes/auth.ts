import { Hono } from "hono";
import { setCookie, deleteCookie, getCookie } from "hono/cookie";
import { z } from "zod";
import { sql } from "../db";
import {
  generateResetToken,
  generateSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "../crypto";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  audit,
  fail,
  ok,
  requireAuth,
} from "../http";
import { rateLimit, signinLockSeconds, recordSigninFailure, clearSigninFailures } from "../rate-limit"; // rateLimit still guards forgot-password
import { sendPushToAll } from "../push";
import { zValidator } from "@hono/zod-validator";
import { hook } from "../validate";

export const authRoutes = new Hono();


/** Best-effort client IP for rate limiting (Vercel sets x-forwarded-for). */
function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

authRoutes.post(
  "/signin",
  zValidator("json",
    z.object({
      identifier: z.string().trim().min(1).max(254),
      password: z.string().min(1).max(200),
    }),
  ),
  async (c) => {
    const { identifier, password } = c.req.valid("json");
    const key = identifier.toLowerCase();
    const ip = clientIp(c);

    // IP throttling first — stops password-guessing across many accounts at once.
    if (!rateLimit(`signin-ip:${ip}`, 30, 15 * 60_000)) {
      return fail(c, 429, "RATE_LIMITED", "Too many tries. Wait a few minutes.");
    }

    // Account lockout: 5 wrong passwords locks this account for 60 seconds.
    const lockSeconds = signinLockSeconds(key);
    if (lockSeconds !== null) {
      return c.json(
        { error: { code: "LOCKED", message: `Too many wrong tries. Try again in ${lockSeconds}s.`, requestId: c.get("requestId"), retryAfter: lockSeconds } },
        429,
      );
    }

    const rows = await sql<
      { id: string; name: string | null; email: string; role: string; password_hash: string; status: string; active_until: string | null }[]
    >`
      SELECT id, name, email, role, password_hash, status, active_until
      FROM users
      WHERE lower(btrim(email)) = ${key} OR lower(btrim(username)) = ${key}
      LIMIT 1
    `;
    let user = rows[0];
    // Lazily deactivate accounts whose active period has ended.
    if (user && user.status === "active" && user.active_until && new Date(user.active_until).getTime() <= Date.now()) {
      await sql`UPDATE users SET status = 'deactivated', updated_at = now() WHERE id = ${user.id}`;
      await sql`UPDATE sessions SET revoked_at = now() WHERE user_id = ${user.id} AND revoked_at IS NULL`;
      user = { ...user, status: "deactivated" };
    }

    // Same response whether the account exists, is deactivated or the password is wrong.
    if (!user || user.status !== "active" || !verifyPassword(password, user.password_hash)) {
      const failure = recordSigninFailure(key);
      if (failure.blocked) {
        return c.json(
          { error: { code: "LOCKED", message: `Too many wrong tries. Try again in ${failure.retryAfter}s.`, requestId: c.get("requestId"), retryAfter: failure.retryAfter } },
          429,
        );
      }
      return c.json(
        { error: { code: "INVALID_CREDENTIALS", message: `Wrong email or password — ${failure.remaining} ${failure.remaining === 1 ? "try" : "tries"} left.`, requestId: c.get("requestId"), attemptsLeft: failure.remaining } },
        400,
      );
    }
    clearSigninFailures(key);

    const token = generateSessionToken();
    await sql`
      INSERT INTO sessions (user_id, token_hash, expires_at)
      VALUES (${user.id}, ${hashToken(token)}, now() + make_interval(secs => ${SESSION_TTL_SECONDS}))
    `;
    await sql`UPDATE users SET last_sign_in_at = now() WHERE id = ${user.id}`;
    await audit(user.id, "auth.login", "user", user.id, { requestId: c.get("requestId") });

    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: true,
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    return ok(c, { name: user.name, email: user.email, role: user.role });
  },
);

authRoutes.post("/signout", async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    await sql`UPDATE sessions SET revoked_at = now() WHERE token_hash = ${hashToken(token)}`;
  }
  deleteCookie(c, SESSION_COOKIE, { httpOnly: true, sameSite: "Lax", secure: true, path: "/" });
  return ok(c, { ok: true });
});

authRoutes.get("/me", requireAuth, async (c) => {
  const user = c.get("user");
  const rows = await sql<{ id: string; name: string | null; email: string; role: string; username: string | null; created_at: string }[]>`
    SELECT id, name, email, role, username, created_at FROM users WHERE id = ${user.id} LIMIT 1
  `;
  const row = rows[0];
  if (!row) return fail(c, 401, "SESSION_EXPIRED", "Your session has expired. Sign in again.");
  return ok(c, {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    username: row.username,
    createdAt: row.created_at,
    impersonation: user.impersonatedBy ? { byName: user.impersonatedBy.name } : null,
  });
});

authRoutes.post(
  "/change-password",
  requireAuth,
  zValidator("json",
    z.object({
      currentPassword: z.string().min(1).max(200),
      newPassword: z.string().min(10, "New password must be at least 10 characters.").max(200),
    }),
    hook,
  ),
  async (c) => {
    const user = c.get("user");
    const { currentPassword, newPassword } = c.req.valid("json");
    const rows = await sql<{ password_hash: string }[]>`
      SELECT password_hash FROM users WHERE id = ${user.id} LIMIT 1
    `;
    const stored = rows[0]?.password_hash;
    if (!stored || !verifyPassword(currentPassword, stored)) {
      return fail(c, 400, "INVALID_CURRENT_PASSWORD", "Your current password is not correct.");
    }
    await sql`UPDATE users SET password_hash = ${hashPassword(newPassword)}, password_changed_at = now(), updated_at = now() WHERE id = ${user.id}`;
    // Keep the current session, revoke all others.
    const token = getCookie(c, SESSION_COOKIE);
    if (token) {
      await sql`
        UPDATE sessions SET revoked_at = now()
        WHERE user_id = ${user.id} AND token_hash <> ${hashToken(token)} AND revoked_at IS NULL
      `;
    }
    await audit(user.id, "auth.change_password", "user", user.id, { requestId: c.get("requestId") });
    return ok(c, { ok: true });
  },
);

authRoutes.post(
  "/forgot-password",
  zValidator("json", z.object({ email: z.string().trim().email().max(254) }), hook),
  async (c) => {
    const { email } = c.req.valid("json");
    const key = email.toLowerCase();
    const ip = clientIp(c);
    if (!rateLimit(`forgot-ip:${ip}`, 10, 15 * 60_000)) {
      return fail(c, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    }
    if (!rateLimit(`forgot:${key}`, 5, 15 * 60_000)) {
      return fail(c, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    }

    const rows = await sql<{ id: string; name: string | null; email: string }[]>`
      SELECT id, name, email FROM users WHERE lower(btrim(email)) = ${key} AND status = 'active' LIMIT 1
    `;
    const user = rows[0];

    const resendKey = process.env.RESEND_API_KEY;
    if (!resendKey) {
      // No email transport configured: notify the store owner so they can generate a 1-time OTP.
      if (user) {
        const display = user.name ? `${user.name} (${user.email})` : user.email;
        const body = `${display} requested a one-time reset code.`;
        await sql`
          INSERT INTO notifications (type, severity, title, body, action_href, action_label, entity_type, entity_id)
          VALUES (
            'password_reset_request',
            'info',
            'Password reset requested',
            ${body},
            '/staff',
            'Open staff',
            'user',
            ${user.id}
          )
        `;
        void sendPushToAll({
          title: "Password reset requested",
          body,
          url: "/notifications",
          tag: `pwd-reset-${user.id}`,
          severity: "info",
        }).catch(() => {});
      }
      return ok(c, { ok: true, mode: "owner_otp" });
    }

    if (user) {
      const token = generateResetToken();
      await sql`
        INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
        VALUES (${user.id}, ${hashToken(token)}, now() + interval '30 minutes')
      `;
      const base = process.env.APP_BASE_URL ?? "https://clothflow-web.vercel.app";
      const url = `${base}/reset-password?token=${encodeURIComponent(token)}`;
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
        body: JSON.stringify({
          from: process.env.RESEND_FROM ?? "ClothFlow <no-reply@clothflow.store>",
          to: [user.email],
          subject: "Reset your ClothFlow password",
          text: `A password reset was requested for your ClothFlow account.\n\nOpen this link within 30 minutes:\n${url}\n\nIf you did not request this, ignore this email.`,
        }),
      });
      if (!res.ok) {
        console.error("resend_failed", res.status, await res.text());
        return fail(c, 503, "EMAIL_UNAVAILABLE", "We couldn't send the email. Try again, or ask the store owner to reset your password.");
      }
    }

    // Same response whether or not the account exists.
    return ok(c, { ok: true });
  },
);

authRoutes.post(
  "/reset-password",
  zValidator("json",
    z.object({
      token: z.string().min(10).max(200),
      password: z.string().min(10, "New password must be at least 10 characters.").max(200),
    }),
    hook,
  ),
  async (c) => {
    const { token, password } = c.req.valid("json");
    const ip = clientIp(c);
    if (!rateLimit(`reset:${ip}`, 10, 15 * 60_000)) {
      return fail(c, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    }
    const rows = await sql<{ id: string; user_id: string; expires_at: Date; used_at: Date | null }[]>`
      SELECT id, user_id, expires_at, used_at FROM password_reset_tokens
      WHERE token_hash = ${hashToken(token)} LIMIT 1
    `;
    const record = rows[0];
    if (!record) return fail(c, 400, "TOKEN_INVALID", "This reset link is not valid.");
    if (record.used_at) return fail(c, 400, "TOKEN_INVALID", "This reset link has already been used.");
    if (new Date(record.expires_at).getTime() < Date.now()) {
      return fail(c, 400, "TOKEN_EXPIRED", "This reset link has expired. Request a new one.");
    }

    await sql.begin(async (tx) => {
      await tx`UPDATE users SET password_hash = ${hashPassword(password)}, password_changed_at = now(), updated_at = now() WHERE id = ${record.user_id}`;
      await tx`UPDATE password_reset_tokens SET used_at = now() WHERE id = ${record.id}`;
      await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${record.user_id} AND revoked_at IS NULL`;
    });
    await audit(record.user_id, "auth.reset_password", "user", record.user_id, {
      requestId: c.get("requestId"),
    });
    return ok(c, { ok: true });
  },
);

authRoutes.post(
  "/reset-password-otp",
  zValidator(
    "json",
    z.object({
      email: z.string().trim().email().max(254),
      otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the store owner."),
      password: z.string().min(10, "New password must be at least 10 characters.").max(200),
    }),
    hook,
  ),
  async (c) => {
    const { email, otp, password } = c.req.valid("json");
    const key = email.toLowerCase();
    const ip = clientIp(c);
    if (!rateLimit(`reset-otp:${ip}`, 10, 15 * 60_000)) {
      return fail(c, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    }

    const users = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE lower(btrim(email)) = ${key} AND status = 'active' LIMIT 1
    `;
    const user = users[0];
    if (!user) return fail(c, 400, "OTP_INVALID", "Invalid email or reset code.");

    const rows = await sql<{ id: string; expires_at: Date; used_at: Date | null }[]>`
      SELECT id, expires_at, used_at FROM password_reset_tokens
      WHERE user_id = ${user.id} AND token_hash = ${hashToken(otp)}
      ORDER BY created_at DESC LIMIT 1
    `;
    const record = rows[0];
    if (!record) return fail(c, 400, "OTP_INVALID", "Invalid email or reset code.");
    if (record.used_at) return fail(c, 400, "OTP_INVALID", "This reset code has already been used.");
    if (new Date(record.expires_at).getTime() < Date.now()) {
      return fail(c, 400, "OTP_EXPIRED", "This reset code has expired. Ask the store owner for a new one.");
    }

    await sql.begin(async (tx) => {
      await tx`UPDATE users SET password_hash = ${hashPassword(password)}, password_changed_at = now(), updated_at = now() WHERE id = ${user.id}`;
      await tx`UPDATE password_reset_tokens SET used_at = now() WHERE id = ${record.id}`;
      await tx`UPDATE sessions SET revoked_at = now() WHERE user_id = ${user.id} AND revoked_at IS NULL`;
    });
    await audit(user.id, "auth.reset_password", "user", user.id, {
      after: { method: "owner_otp" },
      requestId: c.get("requestId"),
    });
    return ok(c, { ok: true });
  },
);
