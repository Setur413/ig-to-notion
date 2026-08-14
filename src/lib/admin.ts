import type { Account } from "./repo";

/** Returns true if the account's stored token is expired or will expire within `days`. */
export function isTokenNearExpiry(expiresAt: string | null, days = 7): boolean {
  if (!expiresAt) return false; // unknown expiry — don't nag, but connection_status still covers hard failures
  const expiryMs = new Date(expiresAt).getTime();
  const thresholdMs = Date.now() + days * 24 * 60 * 60 * 1000;
  return expiryMs <= thresholdMs;
}

/** Whether the admin UI should show a "Reconnect" prompt for this account. */
export function needsReconnect(account: Pick<Account, "connection_status" | "token_expires_at">): boolean {
  if (account.connection_status !== "connected") return true;
  return isTokenNearExpiry(account.token_expires_at);
}
