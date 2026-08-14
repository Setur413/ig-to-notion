# Instagram → Notion Reels Sync

A scheduled polling and synchronization service: an Instagram Professional (Business/Creator)
account authorizes this app via OAuth, and the app periodically imports that account's published
Reels — plus their changing likes, comments, and insights — into a Notion database.

This is **not** a real-time listener and does not support monitoring an arbitrary public Instagram
username. See [API limitations](#api-limitations--unsupported-cases) below.

## Architecture

```
GitHub → GitHub Actions (lint/typecheck/test/build)
       → Vercel (Next.js API routes: OAuth, cron jobs, webhook, manual sync)
       → Supabase/Neon Postgres (accounts, media, metric snapshots, comments, job log)
       → Instagram Graph API (media, insights, comments)
       → Notion API (Published Reels database, optional Comments database)
```

> **Vercel plan note:** the free Hobby plan only allows cron jobs to run **once per day**, and deploys will fail if `vercel.json` specifies anything more frequent. The `vercel.json` in this repo defaults to once-daily schedules (staggered across the day) so it deploys cleanly on Hobby. The design calls for every-15-minutes discovery/metrics jobs — to actually get that cadence, either (a) upgrade the Vercel project to Pro ($20/mo/user), which allows per-minute schedules, or (b) keep Hobby and trigger these same routes from an external scheduler (e.g. cron-job.org, a scheduled GitHub Actions workflow, or Upstash QStash) sending `Authorization: Bearer $CRON_SECRET` on whatever cadence you want — the routes themselves don't care who calls them, only Vercel's *built-in* scheduler is rate-limited.

Two independent scheduled jobs (see `vercel.json`):

- **New-media discovery** (`/api/sync/media`, every 15 min) — finds newly published Reels and
  creates/updates their Notion pages, keyed on the immutable `instagram_media_id`.
- **Metrics refresh** (`/api/sync/metrics`, every 15 min) — refreshes likes/comments/views/reach
  for Reels due for a refresh under a tiered schedule (frequent for new Reels, sparse for old
  ones — see `mediaDueForMetricsRefresh` in `src/lib/repo.ts`), and stores a snapshot of every
  refresh in `instagram_metric_snapshots` for trend analysis.

A third job (`/api/sync/comments`, hourly) syncs comments for recently published Reels.
`/api/webhooks/instagram` receives supported webhook events (comments, mentions) as a
best-effort low-latency signal — polling remains the reliable reconciliation mechanism.

## Admin dashboard

`/admin` shows connected accounts (status, last media/metrics sync, token expiry), a
"Reconnect" prompt for any account that's expired/revoked/erroring or whose token expires
within 7 days, a "Sync now" button (per-account and global), and an error log split into
failed sync jobs and individual Reels stuck in an error state.

It's protected by HTTP Basic Auth via `src/middleware.ts`, gated on `ADMIN_USERNAME` /
`ADMIN_PASSWORD`. Set both before deploying — the middleware fails closed (blocks access
entirely) if either is missing, rather than leaving the dashboard open. This is
single-operator auth; swap in real session-based auth if more than one person needs
access.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in real values
npm run migrate              # applies migrations/001_init.sql to DATABASE_URL
npm run dev
```

Requirements:
- A Postgres database (Supabase or Neon both work; `DATABASE_URL` needs `sslmode=require`).
- A Meta developer app with the Instagram product (Instagram Login) configured, redirect URI
  pointing at `/api/auth/instagram/callback`.
- A Notion internal integration connected to your "Published Reels" database (see `SECURITY.md`
  for what permissions it needs, and connect it via the database's "Connections" menu in Notion).

## Testing

```bash
npm run lint
npm run typecheck
npm test        # vitest — dedup, pagination, retry classification, Notion property mapping
```

`tests/unit/` covers: media deduplication by `instagram_media_id` (never caption/URL), cursor
pagination against the media/comments endpoints, retryable-vs-permanent error classification and
backoff behavior, and the Notion property mapping used for page create/update.

Integration-test stubs (mocked Instagram/Notion HTTP responses) should live in `tests/integration/`
— not included in this scaffold; wire up `msw` or a similar HTTP mock if you want full
request/response-level coverage of the route handlers.

## Deployment

1. Push to GitHub; connect the repo to Vercel.
2. Set all variables from `.env.example` as Vercel environment variables (Production + Preview).
3. Set `CRON_SECRET` — Vercel Cron sends it as `Authorization: Bearer $CRON_SECRET`, which
   `isAuthorizedCronRequest` (`src/lib/cron-auth.ts`) checks on every cron/manual-sync route.
4. Run `npm run migrate` against the production `DATABASE_URL` (or apply `migrations/001_init.sql`
   directly) before first deploy.
5. Register the webhook URL and verify token in the Meta App Dashboard if you want webhook-assisted
   comment/mention updates in addition to polling.
6. GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, tests, and a build on every
   PR and push to `main`.

## API limitations / unsupported cases

- **Only owner-authorized accounts are supported.** The Instagram API is scoped to the account
  that completed OAuth — you cannot poll an arbitrary public username's Reels, captions, or
  insights through the official API. Don't build around scraping; it's unreliable and against
  Meta's terms.
- **Insights are best-effort.** A failed insights request logs a warning and is skipped — it never
  fails the surrounding media/metrics sync.
- **Webhooks are a supplement, not a source of truth.** They cover specific event types (e.g.
  comments, mentions) and are not guaranteed delivery for "a new Reel was published." Polling is
  the reconciliation mechanism.
- **Endpoint fields/permissions drift.** Field names, required scopes, and available metrics
  change between Graph API versions. `src/lib/instagram.ts` centralizes the endpoint version and
  field lists — check developers.facebook.com before bumping `GRAPH_VERSION`.
- **Token lifetime.** Long-lived tokens last ~60 days and must be refreshed before expiry
  (`refreshLongLivedToken`); this scaffold doesn't yet include a scheduled refresh job — add one
  before relying on this in production (see `SECURITY.md`).
