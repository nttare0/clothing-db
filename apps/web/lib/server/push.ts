import * as webpush from "web-push";
import { sql } from "./db";

// Sends Web Push notifications to every subscribed device (all staff who opted in).
// The in-app bell stays the source of truth; push is a courtesy ping.
// Missing VAPID env (e.g. local dev) disables sending quietly instead of throwing.

let configured: boolean | null = null;

function ensureConfigured(): boolean {
  if (configured !== null) return configured;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    configured = false;
    return configured;
  }
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
  return configured;
}

export function pushConfigured(): boolean {
  return ensureConfigured();
}

export function vapidPublicKey(): string | null {
  return ensureConfigured() ? (process.env.VAPID_PUBLIC_KEY ?? null) : null;
}

export type PushPayload = {
  title: string;
  body?: string | null;
  url?: string;
  tag?: string;
  severity?: string;
};

export type PushResult = { sent: number; removed: number; failed: number };

type SubscriptionRow = { id: string; endpoint: string; p256dh: string; auth: string };

async function deliver(subs: SubscriptionRow[], payload: PushPayload): Promise<PushResult> {
  const message = JSON.stringify({
    title: payload.title,
    body: payload.body ?? "",
    url: payload.url ?? "/notifications",
    tag: payload.tag ?? "clothflow",
    severity: payload.severity ?? "info",
  });
  let sent = 0;
  let removed = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          message,
          { TTL: 300 },
        );
        sent += 1;
        await sql`UPDATE push_subscriptions SET last_used_at = now() WHERE id = ${s.id}`;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Browser/push service says the subscription is gone for good.
          await sql`DELETE FROM push_subscriptions WHERE id = ${s.id}`;
          removed += 1;
        } else {
          failed += 1;
          console.error("push_send_failed", status ?? (err instanceof Error ? err.message : err));
        }
      }
    }),
  );
  return { sent, removed, failed };
}

/** Push to every subscribed device (all staff who opted in). Never throws — the sale/stock already committed. */
export async function sendPushToAll(payload: PushPayload): Promise<PushResult> {
  try {
    if (!ensureConfigured()) return { sent: 0, removed: 0, failed: 0 };
    const subs = await sql<SubscriptionRow[]>`SELECT id, endpoint, p256dh, auth FROM push_subscriptions`;
    if (subs.length === 0) return { sent: 0, removed: 0, failed: 0 };
    return await deliver(subs, payload);
  } catch (err) {
    console.error("push_fanout_failed", err instanceof Error ? err.message : err);
    return { sent: 0, removed: 0, failed: 1 };
  }
}

/** Push only to the given user's devices (used by the "Send test notification" action). */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<PushResult> {
  if (!ensureConfigured()) return { sent: 0, removed: 0, failed: 0 };
  const subs = await sql<SubscriptionRow[]>`SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ${userId}`;
  if (subs.length === 0) return { sent: 0, removed: 0, failed: 0 };
  return deliver(subs, payload);
}
