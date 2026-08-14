import { decryptToken } from "./crypto";
import { logger } from "./logger";
import {
  getAllMedia,
  getMediaInsights,
  getAllComments,
  isReel,
  type InstagramMediaItem,
} from "./instagram";
import { upsertReelPage, markReelSyncError, upsertCommentPage } from "./notion";
import {
  type Account,
  upsertMedia,
  markMediaError,
  mediaDueForMetricsRefresh,
  recordMetrics,
  upsertComment,
  touchAccountSync,
  markAccountError,
  createSyncJob,
  completeSyncJob,
  failSyncJob,
} from "./repo";

export interface SyncSummary {
  accountId: string;
  found: number;
  created: number;
  updated: number;
  errors: number;
}

/** Discovers new/updated Reels for one account and upserts them into Notion + Postgres. */
export async function syncNewMedia(account: Account): Promise<SyncSummary> {
  const jobId = await createSyncJob(account.id, "media_discovery");
  const summary: SyncSummary = { accountId: account.id, found: 0, created: 0, updated: 0, errors: 0 };

  try {
    const accessToken = decryptToken(account.encrypted_access_token);
    const allMedia = await getAllMedia(account.instagram_user_id, accessToken);
    const reels: InstagramMediaItem[] = allMedia.filter(isReel);
    summary.found = reels.length;

    for (const reel of reels) {
      try {
        // Insights are best-effort for a brand-new Reel; likes/comments come
        // from the media object itself as a fallback.
        const insights = await getMediaInsights(reel.id, accessToken);
        const pageId = await upsertReelPage(reel, insights);
        const { isNew } = await upsertMedia(account.instagram_user_id, reel, pageId);
        if (isNew) summary.created++;
        else summary.updated++;
      } catch (err) {
        summary.errors++;
        const message = err instanceof Error ? err.message : String(err);
        logger.error("Failed to sync a Reel", { mediaId: reel.id, error: message });
        await markMediaError(reel.id, message);
      }
    }

    await touchAccountSync(account.id, "media");
    await completeSyncJob(jobId);
    return summary;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("Media discovery job failed", { accountId: account.id, error: message });
    await failSyncJob(jobId, message);
    if ((err as { permanent?: boolean }).permanent) {
      await markAccountError(account.id, "error");
    }
    throw err;
  }
}

/** Refreshes metrics for Reels that are due per the tiered schedule. */
export async function syncMetrics(account: Account): Promise<SyncSummary> {
  const jobId = await createSyncJob(account.id, "metrics_refresh");
  const summary: SyncSummary = { accountId: account.id, found: 0, created: 0, updated: 0, errors: 0 };

  try {
    const accessToken = decryptToken(account.encrypted_access_token);
    const due = await mediaDueForMetricsRefresh(account.instagram_user_id);
    summary.found = due.length;

    for (const { instagram_media_id: mediaId } of due) {
      try {
        const insights = await getMediaInsights(mediaId, accessToken);
        if (!insights) {
          // Non-fatal: log and move on, per design requirement that a
          // failed insight request must not fail the whole sync.
          continue;
        }
        await recordMetrics(mediaId, insights);
        summary.updated++;
      } catch (err) {
        summary.errors++;
        const message = err instanceof Error ? err.message : String(err);
        logger.error("Failed to refresh metrics for media", { mediaId, error: message });
        await markMediaError(mediaId, message);
      }
    }

    await touchAccountSync(account.id, "metrics");
    await completeSyncJob(jobId);
    return summary;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await failSyncJob(jobId, message);
    throw err;
  }
}

/** Syncs comments for a single Reel (called per-media, e.g. from a webhook or a dedicated cron). */
export async function syncCommentsForMedia(account: Account, mediaId: string, reelNotionPageId: string) {
  const accessToken = decryptToken(account.encrypted_access_token);
  const comments = await getAllComments(mediaId, accessToken);
  for (const comment of comments) {
    try {
      const notionPageId = await upsertCommentPage(comment, reelNotionPageId);
      await upsertComment(comment, mediaId, notionPageId);
    } catch (err) {
      logger.error("Failed to sync a comment", {
        commentId: comment.id,
        mediaId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return comments.length;
}

export { markReelSyncError };
