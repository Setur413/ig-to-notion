# Security checklist

- [ ] `TOKEN_ENCRYPTION_KEY` is a real 32-byte random key (`openssl rand -base64 32`), stored only
      as a Vercel/host environment variable — never committed, never logged.
- [ ] Instagram access tokens are always encrypted at rest via `encryptToken`/`decryptToken`
      (`src/lib/crypto.ts`). Never store a raw token in the database or logs.
- [ ] `CRON_SECRET` is set in production. Cron and manual-sync routes fail closed
      (`isAuthorizedCronRequest` returns `false`) if it's missing.
- [ ] OAuth `state` is validated on the callback (`src/app/api/auth/instagram/callback/route.ts`)
      to prevent CSRF on the connection flow.
- [ ] Instagram webhook payloads are only accepted after `verifyWebhookSignature` passes
      (HMAC-SHA256 over the raw body using `INSTAGRAM_APP_SECRET_WEBHOOK`).
- [ ] No secrets are ever sent to the browser/frontend — all Instagram/Notion calls happen in
      server-side route handlers, not client components.
- [ ] The structured logger (`src/lib/logger.ts`) redacts known-sensitive keys, but review any
      new `logger.*` call sites that pass raw request/response bodies before shipping.
- [ ] Postgres connections use `DATABASE_URL` with `sslmode=require` (Supabase/Neon default).
- [ ] All outbound requests (`fetchWithTimeout`) have an explicit timeout so a hung upstream
      can't stall a cron invocation indefinitely.
- [ ] Retries only happen for classified `RetryableError`s (429/408/5xx); `PermanentError`s
      (401/403/404) fail immediately and don't burn retry budget or rate limit headroom.
- [ ] Token expiry is monitored (`token_expires_at` on `instagram_accounts`); add a scheduled
      check that calls `refreshLongLivedToken` before expiry and flips `connection_status` to
      `expired` if refresh fails, so the UI can prompt reconnection.
- [ ] Rotate `NOTION_API_KEY`, `INSTAGRAM_APP_SECRET`, and `TOKEN_ENCRYPTION_KEY` on suspected
      compromise; rotating the encryption key requires re-encrypting all stored tokens.
- [ ] `/admin` and `/api/admin/*` are gated behind HTTP Basic Auth (`src/middleware.ts`), using
      `ADMIN_USERNAME`/`ADMIN_PASSWORD`. The middleware fails closed (blocks access) if either is
      unset — don't leave them blank in production. This is single-operator auth; swap in a real
      auth provider before giving more than one person access.
- [ ] Restrict who can call `/api/sync/now` in production — it currently only checks
      `CRON_SECRET`; add real admin auth if it's reachable from a UI end users can access.
