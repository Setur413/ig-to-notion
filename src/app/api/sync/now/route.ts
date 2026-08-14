import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { listActiveAccounts } from "@/lib/repo";
import { syncNewMedia, syncMetrics } from "@/lib/sync";

const bodySchema = z.object({
  accountId: z.string().uuid().optional(), // omit to sync all connected accounts
});

export const dynamic = "force-dynamic";

/**
 * Manual "Sync now" trigger. Gate this behind your own admin auth in
 * addition to (or instead of) the cron secret if it's exposed to end users
 * rather than called from an internal admin tool.
 */
export async function POST(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const allAccounts = await listActiveAccounts();
  const accounts = parsed.data.accountId
    ? allAccounts.filter((a) => a.id === parsed.data.accountId)
    : allAccounts;

  if (accounts.length === 0) {
    return NextResponse.json({ error: "No matching connected account" }, { status: 404 });
  }

  const results = [];
  for (const account of accounts) {
    const media = await syncNewMedia(account).catch((err) => ({ error: String(err) }));
    const metrics = await syncMetrics(account).catch((err) => ({ error: String(err) }));
    results.push({ accountId: account.id, media, metrics });
  }

  return NextResponse.json({ ok: true, results });
}
