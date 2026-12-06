# ClothFlow

**One store. Clear stock. Confident decisions.**

ClothFlow is an internal operations system for a single clothing store: catalogue & variants, inventory & stock counts, purchasing, point of sale (POS), returns, expenses, financial reports, staff permissions, and audit logging.

## Stack

- **Web & API**: Next.js (App Router) + Hono API (`/api/*`) in `apps/web`
- **Database**: PostgreSQL (Supabase) with SQL migrations in `db/migrations/`
- **UI**: Tailwind CSS + shadcn/ui + Lucide icons

## Quick Start (Local Development)

1. **Install dependencies**:
   ```bash
   cd apps/web
   npm install
   ```

2. **Configure environment variables** (`apps/web/.env.local`):
   ```env
   DATABASE_URL=postgresql://user:password@host:5432/postgres
   # Optional: Web Push (VAPID)
   VAPID_PUBLIC_KEY=...
   VAPID_PRIVATE_KEY=...
   VAPID_SUBJECT=mailto:owner@example.com
   # Optional: Email password resets (falls back to owner-issued 6-digit OTP if omitted)
   RESEND_API_KEY=...
   APP_BASE_URL=https://your-domain.com
   ```

3. **Run database migrations** in order from `db/migrations/` (`0001_init.sql` through `0005_push_subscriptions.sql`).

4. **Start the dev server**:
   ```bash
   npm run dev
   ```

## Deploying (Vercel + Supabase)

1. Create a Supabase project and run the SQL files in `db/migrations/`.
2. Import this repository into Vercel with **Root Directory** set to `apps/web`.
3. Add `DATABASE_URL` (and optional `VAPID_*` / `RESEND_API_KEY`) in Vercel Environment Variables.
4. Deploy.
