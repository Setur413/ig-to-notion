import { Client, isFullPage } from "@notionhq/client";
import type { InstagramMediaItem, MediaInsights, InstagramComment } from "./instagram";
import { PermanentError, RetryableError, isRetryableStatus, withRetry } from "./retry";

let client: Client | undefined;
function getClient(): Client {
  if (!client) {
    const auth = process.env.NOTION_API_KEY;
    if (!auth) throw new Error("NOTION_API_KEY is not set");
    client = new Client({ auth });
  }
  return client;
}

function classify(err: unknown): never {
  const status = (err as { status?: number } | undefined)?.status;
  if (typeof status === "number") {
    if (status === 401 || status === 403 || status === 404) {
      throw new PermanentError(`Notion API error (${status})`);
    }
    if (isRetryableStatus(status)) {
      throw new RetryableError(`Notion API error (${status})`, status);
    }
  }
  throw err instanceof Error ? err : new Error(String(err));
}

async function withNotionRetry<T>(fn: () => Promise<T>): Promise<T> {
  return withRetry(async () => {
    try {
      return await fn();
    } catch (err) {
      classify(err);
    }
  });
}

/** Finds an existing Reel page by its Instagram Media ID property, if any. */
export async function findReelPageByMediaId(mediaId: string): Promise<string | null> {
  const databaseId = requireEnv("NOTION_DATABASE_ID");
  const result = await withNotionRetry(() =>
    getClient().databases.query({
      database_id: databaseId,
      filter: {
        property: "Instagram Media ID",
        rich_text: { equals: mediaId },
      },
      page_size: 1,
    })
  );
  const page = result.results[0];
  return page && isFullPage(page) ? page.id : null;
}

export function buildReelProperties(item: InstagramMediaItem, insights: MediaInsights | null) {
  const properties: Record<string, unknown> = {
    Name: { title: [{ text: { content: item.caption?.slice(0, 200) || `Reel ${item.id}` } }] },
    Platform: { select: { name: "Instagram" } },
    "Content Type": { select: { name: "Reel" } },
    "Instagram Media ID": { rich_text: [{ text: { content: item.id } }] },
    Caption: { rich_text: [{ text: { content: (item.caption ?? "").slice(0, 2000) } }] },
    Permalink: item.permalink ? { url: item.permalink } : { url: null },
    "Media URL": item.media_url ? { url: item.media_url } : { url: null },
    "Published At": { date: { start: item.timestamp } },
    Likes: { number: insights?.likes ?? item.like_count ?? 0 },
    Comments: { number: insights?.comments ?? item.comments_count ?? 0 },
    "Last Synced": { date: { start: new Date().toISOString() } },
    "Sync Status": { select: { name: "Imported" } },
    Error: { rich_text: [] },
  };
  if (insights?.views !== undefined) properties.Views = { number: insights.views };
  if (insights?.reach !== undefined) properties.Reach = { number: insights.reach };
  if (insights?.shares !== undefined) properties.Shares = { number: insights.shares };
  if (insights?.saved !== undefined) properties.Saves = { number: insights.saved };
  return properties;
}

/**
 * Creates or updates the Notion page for a Reel, keyed on Instagram Media ID
 * (never on caption/URL — those aren't stable). Returns the Notion page ID.
 */
export async function upsertReelPage(
  item: InstagramMediaItem,
  insights: MediaInsights | null,
  existingPageId?: string | null
): Promise<string> {
  const databaseId = requireEnv("NOTION_DATABASE_ID");
  const properties = buildReelProperties(item, insights);

  const pageId = existingPageId ?? (await findReelPageByMediaId(item.id));

  if (pageId) {
    await withNotionRetry(() =>
      getClient().pages.update({ page_id: pageId, properties: properties as never })
    );
    return pageId;
  }

  const created = await withNotionRetry(() =>
    getClient().pages.create({
      parent: { database_id: databaseId },
      properties: properties as never,
    })
  );
  return created.id;
}

/** Writes a sync error onto the Reel's Notion page without touching other fields. */
export async function markReelSyncError(pageId: string, message: string): Promise<void> {
  await withNotionRetry(() =>
    getClient().pages.update({
      page_id: pageId,
      properties: {
        "Sync Status": { select: { name: "Error" } },
        Error: { rich_text: [{ text: { content: message.slice(0, 1900) } }] },
      } as never,
    })
  );
}

/** Finds an existing comment page by Instagram Comment ID, if a comments DB is configured. */
export async function findCommentPage(commentId: string): Promise<string | null> {
  const databaseId = process.env.NOTION_COMMENTS_DATABASE_ID;
  if (!databaseId) return null;
  const result = await withNotionRetry(() =>
    getClient().databases.query({
      database_id: databaseId,
      filter: { property: "Instagram Comment ID", rich_text: { equals: commentId } },
      page_size: 1,
    })
  );
  const page = result.results[0];
  return page && isFullPage(page) ? page.id : null;
}

export async function upsertCommentPage(
  comment: InstagramComment,
  reelPageId: string,
  existingPageId?: string | null
): Promise<string | null> {
  const databaseId = process.env.NOTION_COMMENTS_DATABASE_ID;
  if (!databaseId) return null; // comments DB is optional per the design doc

  const properties = {
    Name: { title: [{ text: { content: (comment.text || "(empty comment)").slice(0, 200) } }] },
    "Instagram Comment ID": { rich_text: [{ text: { content: comment.id } }] },
    Text: { rich_text: [{ text: { content: (comment.text ?? "").slice(0, 2000) } }] },
    Username: { rich_text: [{ text: { content: comment.username ?? "" } }] },
    "Posted At": { date: { start: comment.timestamp } },
    Likes: { number: comment.like_count ?? 0 },
    Hidden: { checkbox: comment.hidden ?? false },
    Reel: { relation: [{ id: reelPageId }] },
  };

  const pageId = existingPageId ?? (await findCommentPage(comment.id));
  if (pageId) {
    await withNotionRetry(() => getClient().pages.update({ page_id: pageId, properties: properties as never }));
    return pageId;
  }
  const created = await withNotionRetry(() =>
    getClient().pages.create({ parent: { database_id: databaseId }, properties: properties as never })
  );
  return created.id;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
