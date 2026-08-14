/**
 * Vercel Cron sends requests with an `Authorization: Bearer $CRON_SECRET`
 * header when CRON_SECRET is configured (as of Vercel's cron auth support).
 * The manual "Sync now" endpoint should require the same header when called
 * from an authenticated admin UI/action, or from Vercel Cron itself.
 */
export function isAuthorizedCronRequest(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed if misconfigured
  const header = req.headers.get("authorization");
  return header === `Bearer ${secret}`;
}
