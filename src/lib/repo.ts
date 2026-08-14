import { query, queryOne, withTransaction } from "./db";
import { encryptToken } from "./crypto";
import type { InstagramMediaItem, MediaInsights, InstagramComment } from "./instagram";

export interface Account {
  id: string;
  instagram_user_id: string;
  username: string;
  encrypted_access_token: string;
  token_expires_at: string | null;
  connection_status: "connected" | "expired" | "revoked" | "error";
  last_media_sync_at: string | null;
  last_metrics_sync_at: string | null;
}

export async function upsertAccount(params: {
  instagramUserId: string;
  username: string;
  accessToken: string;
  expiresInSeconds: number | null;
}): Promise<Account> {
  const encrypted = encryptToken(params.accessToken);
  const expiresAt = params.expiresInSeconds
    ? new Date(Date.now() + params.expiresInSeconds * 1000).toISOString()
    : null;

  const row = await queryOne<Account>(
    `INSERT INTO instagram_accounts
       (instagram_user_id, username, encrypted_access_token, token_expires_at, connection_status)
     VALUES ($1, $2, $3, $4, 'connected')
     ON CONFLICT (instagram_user_id) DO UPDATE SET
       username = EXCLUDED.username,
       encrypted_access_token = EXCLUDED.encrypted_access_token,
       token_expires_at = EXCLUDED.token_expires_at,
       connection_status = 'connected',
       updated_at = now()
     RETURNING *`,
    [params.instagramUserId, params.username, encrypted, expiresAt]
  );
  if (!row) throw new Error("Failed to upsert Instagram account");
  return row;
}

export async function listActiveAccounts(): Promise<Account[]> {
  return query<Account>(`SELECT * FROM instagram_accounts WHERE connection_status = 'connected'`);
}

/** All accounts regardless of status, for the admin dashboard (needs to show expired/error ones too). */
export async function listAllAccounts(): Promise<Account[]> {
  return query<Account>(`SELECT * FROM instagram_accounts ORDER BY created_at DESC`);
}

export async function markAccountError(accountId: string, status: Account["connection_status"]): Promise<void> {
  await query(`UPDATE instagram_accounts SET connection_status = $2, updated_at = now() WHERE id = $1`, [
    accountId,
    status,
  ]);
}

export async function touchAccountSync(accountId: string, field: "media" | "metrics"): Promise<void> {
  const column = field === "media" ? "last_media_sync_at" : "last_metrics_sync_at";
  await query(`UPDATE instagram_accounts SET ${column} = now(), updated_at = now() WHERE id = $1`, [accountId]);
}

/** Upsert media metadata. Returns { isNew } so callers can branch cheaply. */
export async function upsertMedia(
  igUserId: string,
  item: InstagramMediaItem,
  notionPageId: string
): Promise<{ isNew: boolean }> {
  const existing = await queryOne(`SELECT id FROM instagram_media WHERE instagram_media_id = $1`, [item.id]);

  await query(
    `INSERT INTO instagram_media (
       instagram_media_id, instagram_user_id, notion_page_id, media_type, media_product_type,
       caption, media_url, thumbnail_url, permalink, published_at,
       latest_likes, latest_comments, last_synced_at, sync_status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now(), 'imported')
     ON CONFLICT (instagram_media_id) DO UPDATE SET
       notion_page_id = EXCLUDED.notion_page_id,
       caption = EXCLUDED.caption,
       media_url = EXCLUDED.media_url,
       thumbnail_url = EXCLUDED.thumbnail_url,
       permalink = EXCLUDED.permalink,
       latest_likes = EXCLUDED.latest_likes,
       latest_comments = EXCLUDED.latest_comments,
       last_synced_at = now(),
       sync_status = 'imported',
       last_error = NULL,
       updated_at = now()`,
    [
      item.id,
      igUserId,
      notionPageId,
      item.media_type,
      item.media_product_type ?? null,
      item.caption ?? null,
      item.media_url ?? null,
      item.thumbnail_url ?? null,
      item.permalink ?? null,
      item.timestamp,
      item.like_count ?? 0,
      item.comments_count ?? 0,
    ]
  );

  return { isNew: existing === null };
}

export async function markMediaError(mediaId: string, message: string): Promise<void> {
  await query(
    `UPDATE instagram_media SET sync_status = 'error', last_error = $2, updated_at = now()
     WHERE instagram_media_id = $1`,
    [mediaId, message.slice(0, 4000)]
  );
}

/**
 * Returns media due for a metrics refresh, per the tiered schedule:
 * 0-24h -> every 15min, 1-7d -> hourly, 8-30d -> 2x/day, older -> daily.
 */
export async function mediaDueForMetricsRefresh(igUserId: string): Promise<Array<{ instagram_media_id: string }>> {
  return query<{ instagram_media_id: string }>(
    `SELECT instagram_media_id FROM instagram_media
     WHERE instagram_user_id = $1
       AND sync_status != 'error'
       AND (
         (published_at > now() - interval '24 hours' AND (last_synced_at IS NULL OR last_synced_at < now() - interval '15 minutes'))
         OR (published_at BETWEEN now() - interval '7 days' AND now() - interval '24 hours'
             AND (last_synced_at IS NULL OR last_synced_at < now() - interval '1 hour'))
         OR (published_at BETWEEN now() - interval '30 days' AND now() - interval '7 days'
             AND (last_synced_at IS NULL OR last_synced_at < now() - interval '12 hours'))
         OR (published_at < now() - interval '30 days'
             AND (last_synced_at IS NULL OR last_synced_at < now() - interval '24 hours'))
       )`,
    [igUserId]
  );
}

export async function recordMetrics(mediaId: string, insights: MediaInsights): Promise<void> {
  await withTransaction(async (tx) => {
    await tx(
      `UPDATE instagram_media SET
         latest_likes = COALESCE($2, latest_likes),
         latest_comments = COALESCE($3, latest_comments),
         latest_views = COALESCE($4, latest_views),
         latest_reach = COALESCE($5, latest_reach),
         latest_shares = COALESCE($6, latest_shares),
         latest_saves = COALESCE($7, latest_saves),
         last_synced_at = now(),
         sync_status = 'imported',
         updated_at = now()
       WHERE instagram_media_id = $1`,
      [mediaId, insights.likes, insights.comments, insights.views, insights.reach, insights.shares, insights.saved]
    );
    await tx(
      `INSERT INTO instagram_metric_snapshots
         (instagram_media_id, likes, comments, views, reach, shares, saves, raw_response_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        mediaId,
        insights.likes ?? null,
        insights.comments ?? null,
        insights.views ?? null,
        insights.reach ?? null,
        insights.shares ?? null,
        insights.saved ?? null,
        JSON.stringify(insights),
      ]
    );
  });
}

export async function upsertComment(comment: InstagramComment, mediaId: string, notionPageId: string | null) {
  await query(
    `INSERT INTO instagram_comments
       (instagram_comment_id, instagram_media_id, username, text, published_at, like_count, hidden, notion_page_id, last_synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
     ON CONFLICT (instagram_comment_id) DO UPDATE SET
       text = EXCLUDED.text,
       like_count = EXCLUDED.like_count,
       hidden = EXCLUDED.hidden,
       notion_page_id = COALESCE(EXCLUDED.notion_page_id, instagram_comments.notion_page_id),
       last_synced_at = now(),
       updated_at = now()`,
    [comment.id, mediaId, comment.username ?? null, comment.text ?? null, comment.timestamp, comment.like_count ?? 0, comment.hidden ?? false, notionPageId]
  );
}

export async function createSyncJob(accountId: string, jobType: string, mediaId?: string): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO sync_jobs (account_id, media_id, job_type, status, started_at)
     VALUES ($1, $2, $3, 'running', now()) RETURNING id`,
    [accountId, mediaId ?? null, jobType]
  );
  if (!row) throw new Error("Failed to create sync job");
  return row.id;
}

export async function completeSyncJob(jobId: string): Promise<void> {
  await query(`UPDATE sync_jobs SET status = 'succeeded', completed_at = now() WHERE id = $1`, [jobId]);
}

export async function failSyncJob(jobId: string, message: string): Promise<void> {
  await query(
    `UPDATE sync_jobs SET status = 'failed', error_message = $2, attempts = attempts + 1, completed_at = now()
     WHERE id = $1`,
    [jobId, message.slice(0, 4000)]
  );
}

export interface JobLogEntry {
  id: string;
  account_id: string | null;
  username: string | null;
  media_id: string | null;
  job_type: string;
  status: string;
  attempts: number;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

/** Recent sync job history for the admin log, newest first. */
export async function listRecentJobs(limit = 50, onlyFailed = false): Promise<JobLogEntry[]> {
  return query<JobLogEntry>(
    `SELECT j.id, j.account_id, a.username, j.media_id, j.job_type, j.status, j.attempts,
            j.error_message, j.started_at, j.completed_at, j.created_at
     FROM sync_jobs j
     LEFT JOIN instagram_accounts a ON a.id = j.account_id
     ${onlyFailed ? "WHERE j.status = 'failed'" : ""}
     ORDER BY j.created_at DESC
     LIMIT $1`,
    [limit]
  );
}

export interface MediaErrorEntry {
  instagram_media_id: string;
  instagram_user_id: string;
  username: string | null;
  permalink: string | null;
  last_error: string | null;
  updated_at: string;
}

/** Reels currently in an error state, for the admin error log. */
export async function listRecentMediaErrors(limit = 50): Promise<MediaErrorEntry[]> {
  return query<MediaErrorEntry>(
    `SELECT m.instagram_media_id, m.instagram_user_id, a.username, m.permalink, m.last_error, m.updated_at
     FROM instagram_media m
     LEFT JOIN instagram_accounts a ON a.instagram_user_id = m.instagram_user_id
     WHERE m.sync_status = 'error'
     ORDER BY m.updated_at DESC
     LIMIT $1`,
    [limit]
  );
}
