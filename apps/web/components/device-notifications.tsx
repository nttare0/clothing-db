"use client";

import { useEffect, useState } from "react";
import { BellRingIcon, BellOffIcon, SendIcon } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type PushStatus = { configured: boolean; subscriptions: number };

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) output[i] = rawData.charCodeAt(i);
  return output;
}

function browserSubscriptionKey(sub: PushSubscription, name: "p256dh" | "auth"): string {
  const keys = sub.toJSON().keys as Record<string, string | undefined> | undefined;
  const value = keys?.[name];
  if (!value) throw new Error("Subscription keys are missing in this browser.");
  return value;
}

/**
 * Opt this device in/out of push notifications (low-stock alerts land on the
 * phone/PC even when ClothFlow is closed). All staff can opt in; the bell in
 * the app keeps working regardless.
 */
export function DeviceNotifications() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Defer past hydration so capability detection never renders differently on server vs client.
      await Promise.resolve();
      const can =
        typeof window !== "undefined" &&
        window.isSecureContext &&
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window;
      if (cancelled) return;
      setSupported(can);
      if (!can) return;
      setPermission(Notification.permission);
      try {
        const status = await api<PushStatus>("/push/status");
        if (!cancelled) setConfigured(status.configured);
      } catch {
        if (!cancelled) setConfigured(false);
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (!cancelled) setEnabled(Boolean(sub));
      } catch {
        if (!cancelled) setEnabled(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function enable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const granted = await Notification.requestPermission();
      setPermission(granted);
      if (granted !== "granted") {
        toast.error("Notifications are blocked. Allow notifications for ClothFlow in your browser settings, then try again.");
        return;
      }
      const { publicKey } = await api<{ publicKey: string }>("/push/public-key");
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
      await api("/push/subscribe", {
        method: "POST",
        body: {
          endpoint: sub.endpoint,
          p256dh: browserSubscriptionKey(sub, "p256dh"),
          auth: browserSubscriptionKey(sub, "auth"),
          userAgent: navigator.userAgent.slice(0, 300),
        },
      });
      setEnabled(true);
      toast.success("Device notifications enabled", { description: "Low-stock alerts will reach this device." });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "We couldn't enable device notifications. Please try again.";
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        try {
          await sub.unsubscribe();
        } catch {
          // browser-side unsubscribe is best-effort; server row is removed regardless
        }
        await api("/push/unsubscribe", { method: "POST", body: { endpoint } });
      }
      setEnabled(false);
      toast.success("Device notifications disabled", { description: "This device will no longer get alerts." });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "We couldn't disable device notifications. Please try again.";
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    try {
      await api("/push/test", { method: "POST" });
      toast.success("Test notification sent", { description: "It should reach this device in a few seconds." });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "The test notification couldn't be sent. Please try again.";
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  const unsupportedNote =
    supported === false
      ? "This browser can't receive device notifications. On iPhone/iPad, install ClothFlow to your Home Screen first (Share → Add to Home Screen), then open it from there."
      : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><BellRingIcon className="size-4" aria-hidden /> Device notifications</CardTitle>
        <CardDescription>Get low-stock alerts on this phone or computer, even when ClothFlow is closed. Each device is opted in separately.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {supported === null || (supported && configured === null) ? (
          <Skeleton className="h-9 w-56" />
        ) : unsupportedNote ? (
          <p className="text-sm text-muted-foreground">{unsupportedNote}</p>
        ) : configured === false ? (
          <p className="text-sm text-muted-foreground">Device notifications are not configured on this store yet. Ask the store administrator to set them up.</p>
        ) : (
          <>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              {enabled ? (
                <>
                  <BellRingIcon className="size-4 text-emerald-600" aria-hidden />
                  Enabled on this device.
                </>
              ) : (
                <>
                  <BellOffIcon className="size-4" aria-hidden />
                  Not enabled on this device.
                  {permission === "denied" ? " Notifications are blocked in this browser — allow them in browser settings first." : ""}
                </>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {enabled ? (
                <>
                  <Button variant="outline" onClick={disable} disabled={busy}>
                    <BellOffIcon aria-hidden /> {busy ? "Working…" : "Disable on this device"}
                  </Button>
                  <Button variant="secondary" onClick={sendTest} disabled={busy}>
                    <SendIcon aria-hidden /> Send test notification
                  </Button>
                </>
              ) : (
                <Button onClick={enable} disabled={busy || permission === "denied"}>
                  <BellRingIcon aria-hidden /> {busy ? "Working…" : "Enable on this device"}
                </Button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">Works in Chrome, Edge, Firefox and on installed iPhones/iPads. The bell inside ClothFlow keeps working either way.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
