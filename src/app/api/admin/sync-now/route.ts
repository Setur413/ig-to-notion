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
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const allAccounts = await listAllAccounts();
  const accounts = parsed.data.accountId
    ? allAccounts.filter((a) => a.id === parsed.data.accountId)
    : allAccounts.filter((a) => a.connection_status === "connected");

  if (accounts.length === 0) {
    return NextResponse.json({ error: "No matching connected account" }, { status: 404 });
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
}
