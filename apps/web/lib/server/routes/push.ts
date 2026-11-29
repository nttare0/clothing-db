import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { sql } from "../db";
import { audit, fail, ok, requireAuth } from "../http";
import { pushConfigured, sendPushToUser, vapidPublicKey } from "../push";
import { hook } from "../validate";

// Web Push subscriptions: one row per browser/PWA installation per user.
// Any signed-in staff member may opt in or out on their own devices.
export const pushRoutes = new Hono();

pushRoutes.get("/public-key", requireAuth, (c) => {
  const publicKey = vapidPublicKey();
  if (!publicKey) {
    return fail(c, 503, "PUSH_NOT_CONFIGURED", "Device notifications are not configured on this store yet.");
  }
  return ok(c, { publicKey });
});

pushRoutes.get("/status", requireAuth, async (c) => {
  const user = c.get("user");
  const rows = await sql<{ n: string }[]>`SELECT COUNT(*)::text AS n FROM push_subscriptions WHERE user_id = ${user.id}`;
  return ok(c, { configured: pushConfigured(), subscriptions: Number(rows[0]?.n ?? 0) });
});

/** Rough, human-readable label for the device an alert is going to. */
function summarizeUserAgent(ua?: string | null): string {
  if (!ua) return "A device";
  const s = ua.toLowerCase();
  const browser = s.includes("edg/")
    ? "Edge"
    : s.includes("firefox/")
      ? "Firefox"
      : s.includes("chrome/")
        ? "Chrome"
        : s.includes("safari/") && !s.includes("chrome/")
          ? "Safari"
          : "A browser";
  const os = /iphone|ipad|ipod/.test(s)
    ? "iPhone/iPad"
    : s.includes("android")
      ? "Android"
      : /windows/.test(s)
        ? "Windows"
        : /mac os x/.test(s)
          ? "Mac"
          : /linux|cros/.test(s)
            ? "Linux"
            : null;
  return os ? `${browser} on ${os}` : browser;
}

const subscribeBody = z.object({
  endpoint: z.string().url().max(2048).refine((v) => v.startsWith("https://"), "Subscription endpoint must be https."),
  p256dh: z.string().min(1).max(512),
  auth: z.string().min(1).max(512),
  userAgent: z.string().max(300).optional(),
});

pushRoutes.post("/subscribe", requireAuth, zValidator("json", subscribeBody, hook), async (c) => {
  const user = c.get("user");
  const body = c.req.valid("json");
  // The endpoint identifies a browser installation; refresh it on re-subscribe.
  await sql`
    INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
    VALUES (${user.id}, ${body.endpoint}, ${body.p256dh}, ${body.auth}, ${body.userAgent ?? null})
    ON CONFLICT (endpoint) DO UPDATE SET
      user_id = EXCLUDED.user_id,
      p256dh = EXCLUDED.p256dh,
      auth = EXCLUDED.auth,
      user_agent = EXCLUDED.user_agent,
      failed_at = NULL
  `;
  // Never log the push endpoint itself — it grants push access to this device.
  // A rough "browser on OS" label is enough for staff reading the log.
  await audit(user.id, "push.subscribe", "push_subscription", null, { after: { device: summarizeUserAgent(body.userAgent) }, requestId: c.get("requestId") });
  return ok(c, { ok: true }, 201);
});

const unsubscribeBody = z.object({
  endpoint: z.string().url().max(2048),
});

pushRoutes.post("/unsubscribe", requireAuth, zValidator("json", unsubscribeBody, hook), async (c) => {
  const user = c.get("user");
  const body = c.req.valid("json");
  await sql`DELETE FROM push_subscriptions WHERE user_id = ${user.id} AND endpoint = ${body.endpoint}`;
  return ok(c, { ok: true });
});

pushRoutes.post("/test", requireAuth, async (c) => {
  const user = c.get("user");
  const result = await sendPushToUser(user.id, {
    title: "ClothFlow test notification",
    body: "If you can read this, device notifications work on this phone or PC.",
    url: "/notifications",
    tag: "clothflow-test",
  });
  if (result.sent === 0 && result.removed === 0 && result.failed === 0) {
    return fail(c, 404, "NOT_SUBSCRIBED", "This device is not subscribed yet. Enable device notifications first.");
  }
  return ok(c, result);
});
