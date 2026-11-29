import { api } from "./api";

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) output[i] = rawData.charCodeAt(i);
  return output;
}

export function subscriptionKeys(sub: PushSubscription, name: "p256dh" | "auth"): string {
  const keys = sub.toJSON().keys as Record<string, string | undefined> | undefined;
  const value = keys?.[name];
  if (!value) throw new Error("Subscription keys are missing in this browser.");
  return value;
}

/** True when this browser could receive Web Push at all. */
export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/**
 * Register the service worker and subscribe this device to push, then tell
 * the server. Assumes Notification permission is already "granted" — the
 * caller is responsible for asking (explicitly or via the one-time default).
 * Throws on any failure; callers choose how loud to be about it.
 */
export async function subscribeThisDevice(): Promise<void> {
  const reg = await navigator.serviceWorker.register("/sw.js");
  const { publicKey } = await api<{ publicKey: string }>("/push/public-key");
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
  });
  await api("/push/subscribe", {
    method: "POST",
    body: {
      endpoint: sub.endpoint,
      p256dh: subscriptionKeys(sub, "p256dh"),
      auth: subscriptionKeys(sub, "auth"),
      userAgent: navigator.userAgent.slice(0, 300),
    },
  });
}
