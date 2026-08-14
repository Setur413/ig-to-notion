import { NextResponse } from "next/server";
import { listAllAccounts } from "@/lib/repo";
import { needsReconnect } from "@/lib/admin";

// Prevent Next.js from statically pre-rendering this route at build time —
// it must run per-request (also true in spirit for any route touching the DB).
export const dynamic = "force-dynamic";

// Auth is enforced by src/middleware.ts (Basic Auth) for the whole /api/admin/* path.
export async function GET() {
  const accounts = await listAllAccounts();
  const enriched = accounts.map((a) => ({
    id: a.id,
    username: a.username,
    instagramUserId: a.instagram_user_id,
    connectionStatus: a.connection_status,
    tokenExpiresAt: a.token_expires_at,
    lastMediaSyncAt: a.last_media_sync_at,
    lastMetricsSyncAt: a.last_metrics_sync_at,
    needsReconnect: needsReconnect(a),
  }));
  return NextResponse.json({ accounts: enriched });
}
