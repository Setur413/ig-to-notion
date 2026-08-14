import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { listActiveAccounts } from "@/lib/repo";
import { query } from "@/lib/db";
import { syncCommentsForMedia } from "@/lib/sync";
import { logger } from "@/lib/logger";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Comments churn most on recent Reels; older ones are synced far less often
// to keep API usage bounded. Adjust the window/limit to taste.
const RECENT_WINDOW = "interval '14 days'";
const MAX_MEDIA_PER_ACCOUNT = 25;

export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const accounts = await listActiveAccounts();
  let totalSynced = 0;

  for (const account of accounts) {
    const recentMedia = await query<{ instagram_media_id: string; notion_page_id: string | null }>(
      `SELECT instagram_media_id, notion_page_id FROM instagram_media
       WHERE instagram_user_id = $1
         AND published_at > now() - ${RECENT_WINDOW}
         AND notion_page_id IS NOT NULL
       ORDER BY published_at DESC
       LIMIT ${MAX_MEDIA_PER_ACCOUNT}`,
      [account.instagram_user_id]
    );

    for (const media of recentMedia) {
      try {
        const count = await syncCommentsForMedia(account, media.instagram_media_id, media.notion_page_id!);
        totalSynced += count;
      } catch (err) {
        logger.error("Comment sync failed for media", {
          mediaId: media.instagram_media_id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  logger.info("Comments sync cron completed", { accountCount: accounts.length, totalSynced });
  return NextResponse.json({ ok: true, totalSynced });
}
