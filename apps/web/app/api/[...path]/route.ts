import { createApp } from "@/lib/server/app";

// ClothFlow API served as a same-origin Next.js route handler.
// Browser calls /api/* on this origin; the web app and API share a cookie
// and deployment, so there is no cross-project proxy or CORS surface.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Bound the function: a hung query or pooler wait can't run for minutes
// holding a pooled connection hostage — it dies fast and the client fails fast too.
export const maxDuration = 20;
// NOTE: 'preferredRegion' is deprecated/ignored in Next 16 (build warns).
// vercel.json requests fra1 for functions, but on the Hobby plan functions
// run in the project default region (iad1). The iad1 -> Supabase eu-central-1
// RTT is why the dashboard parallelizes its queries (see db.ts max:4).
const app = createApp();
const serve = (req: Request) => app.fetch(req);

export const GET = serve;
export const POST = serve;
export const PATCH = serve;
export const PUT = serve;
export const DELETE = serve;
export const OPTIONS = serve;
