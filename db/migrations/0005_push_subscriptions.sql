-- Device push subscriptions (Web Push / VAPID) for the notification bell.
-- One row per browser/PWA installation per user; an endpoint is unique to a
-- browser instance, so re-subscribing with the same endpoint upserts.
-- Rows are deleted when the push service reports 404/410 (expired/unsubscribed).

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  failed_at timestamptz
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id);
COMMENT ON TABLE push_subscriptions IS 'Web Push endpoints for device notifications. Deleting a row stops pushes to that device; subscriptions are refreshed/removed automatically on push-service errors.';
