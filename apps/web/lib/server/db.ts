import postgres from "postgres";

// Lazily created on first use so `next build` (which imports route modules)
// never requires DATABASE_URL at build time.
const connectionString = process.env.DATABASE_URL;

type Sql = ReturnType<typeof postgres>;

let client: Sql | null = null;

function getClient(): Sql {
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }
  if (!client) {
    // Supabase pooler (transaction mode) note: prepared statements must be disabled.
    // `max` stays low — each serverless invocation opens at most this many connections.
    // Local development/testing against a plain postgres (sslmode=disable) opts out;
    // hosted databases (Supabase pooler) keep require by default.
    const sslDisabled = /[?&]sslmode=disable(&|$)/.test(connectionString);
    client = postgres(connectionString, {
      ssl: sslDisabled ? false : "require",
      prepare: false,
      // Serverless: keep the pool tiny — each invocation only needs a few
      // connections. The dashboard fires ~6 queries at once; with max:1 they
      // serialized onto a single socket, and over the iad1 -> eu-central-1
      // route that silently ate the whole request budget (client aborts at
      // 15s, so users saw "ClothFlow is taking too long to answer"). Four
      // connections still stay well inside Supavisor's limits while letting
      // the dashboard's Promise.all actually overlap.
      max: 4,
      idle_timeout: 20,
      // Serverless lambdas get frozen between invocations — timers don't run,
      // so an idle socket can sit half-dead for minutes and get hung on next
      // use. Recycle every connection after 60s so stale sockets are never
      // reused.
      max_lifetime: 60,
      // Fail fast instead of hanging the request for 10s on a stalled connect.
      connect_timeout: 5,
      connection: {
        application_name: "clothflow-web",
        // Belt and braces: kill runaway statements and lock waits server-side.
        statement_timeout: 15000,
        lock_timeout: 5000,
        idle_in_transaction_session_timeout: 10000,
      },
    });
  }
  return client;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const sql: Sql = new Proxy((() => {}) as any, {
  get(_target, prop, _receiver) {
    const instance = getClient() as any;
    const value = instance[prop];
    return typeof value === "function" ? value.bind(instance) : value;
  },
  apply(_target, _thisArg, args) {
    return (getClient() as any)(...args);
  },
});
