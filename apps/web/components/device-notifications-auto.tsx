"use client";

import { useEffect } from "react";
import { api } from "@/lib/api";
import { pushSupported, subscribeThisDevice } from "@/lib/push-client";
import { useDemoActive } from "@/lib/demo-state";

const AUTO_PROMPTED_KEY = "clothflow_push_autoprompted";

/**
 * Device notifications are ON by default. On each app load this:
 *  - re-subscribes silently when the browser permission is already granted
 *    but this device has no push subscription (e.g. after storage cleared);
 *  - asks once, automatically, when permission is untouched — the browser
 *    shows its normal prompt a single time per device, then we never nag.
 * Staff can always manage the device from Profile → Device notifications,
 * and the in-app bell works regardless. Failures stay silent — the profile
 * card offers manual enable if anything goes wrong.
 */
export function DeviceNotificationsAuto() {
  const demoOn = useDemoActive();

  useEffect(() => {
    if (demoOn) return;
    let cancelled = false;
    (async () => {
      // Defer past hydration so nothing here touches the server render.
      await Promise.resolve();
      if (cancelled || !pushSupported()) return;
      try {
        const status = await api<{ configured: boolean }>("/push/status");
        if (!status.configured) return;
      } catch {
        return; // unconfigured or signed out — nothing to do
      }
      try {
        if (Notification.permission === "granted") {
          const reg = await navigator.serviceWorker.getRegistration();
          const existing = await reg?.pushManager.getSubscription();
          if (existing) return;
          await subscribeThisDevice();
          return;
        }
        if (Notification.permission === "default") {
          try {
            if (window.localStorage.getItem(AUTO_PROMPTED_KEY)) return;
            // Mark before prompting — the prompt must never repeat on this device.
            window.localStorage.setItem(AUTO_PROMPTED_KEY, "1");
          } catch {
            // Storage unavailable — still fine to ask once for this page load.
          }
          const granted = await Notification.requestPermission();
          if (granted === "granted") await subscribeThisDevice();
        }
      } catch {
        // Silent: profile → Device notifications remains the manual path.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [demoOn]);

  return null;
}
