import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { listAllAccounts } from "@/lib/repo";
import { syncNewMedia, syncMetrics } from "@/lib/sync";

const bodySchema = z.object({
  accountId: z.string().uuid().optional(),
});

export const dynamic = "force-dynamic";

// Auth is enforced by src/middleware.ts for the whole /api/admin/* path —
// no separate CRON_SECRET check needed here, unlike /api/sync/now.
export async function POST(req: NextRequest) {
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const allAccounts = await listAllAccounts();
    const accounts = parsed.data.accountId
      ? allAccounts.filter((a) => a.id === parsed.data.accountId)
      : allAccounts.filter((a) => a.connection_status === "connected");

    if (accounts.length === 0) {
      const message = allAccounts.length === 0
        ? "No Instagram account is connected yet. Connect one at /api/auth/instagram first."
        : "No matching connected account (it may need reconnecting).";
      return NextResponse.json({ error: message }, { status: 404 });
    }

    const results = [];
    for (const account of accounts) {
      const media = await syncNewMedia(account).catch((err) => ({
        error: err instanceof Error ? err.message : String(err),
      }));
      const metrics = await syncMetrics(account).catch((err) => ({
        error: err instanceof Error ? err.message : String(err),
      }));
      results.push({ accountId: account.id, username: account.username, media, metrics });
    }

    return NextResponse.json({ ok: true, results });
  } catch (err) {
    // Always return clean JSON, even for unexpected failures (e.g. a DB
    // connectivity issue), so the admin UI never has to guess at a shape.
    const message = err instanceof Error ? err.message : "Unexpected error running sync";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
