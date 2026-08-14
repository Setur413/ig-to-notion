import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { listActiveAccounts } from "@/lib/repo";
import { syncMetrics } from "@/lib/sync";
import { logger } from "@/lib/logger";

// Configured in vercel.json to run every 15 minutes; the tiered schedule in
// mediaDueForMetricsRefresh() decides which media actually gets refreshed.
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const accounts = await listActiveAccounts();
  const results = await Promise.allSettled(accounts.map((account) => syncMetrics(account)));

  const summary = results.map((r, i) =>
    r.status === "fulfilled"
      ? r.value
      : { accountId: accounts[i]!.id, error: r.reason instanceof Error ? r.reason.message : String(r.reason) }
  );

  logger.info("Metrics refresh cron completed", { accountCount: accounts.length });
  return NextResponse.json({ ok: true, results: summary });
}
