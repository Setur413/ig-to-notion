import { createHmac, timingSafeEqual } from "node:crypto";
import { PermanentError, RetryableError, isRetryableStatus, withRetry } from "./retry";
import { logger } from "./logger";

// NOTE: Endpoint paths/fields below reflect the Instagram API with Instagram
// Login as of this writing. Field availability and permission names change
// between API versions — confirm against developers.facebook.com before
// deploying, per the design doc's caution against hardcoding assumptions.
const GRAPH_VERSION = "v21.0";
const GRAPH_BASE = `https://graph.instagram.com/${GRAPH_VERSION}`;
const OAUTH_BASE = "https://api.instagram.com/oauth";
const REQUEST_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function graphRequest<T>(url: string, init?: RequestInit): Promise<T> {
  return withRetry(async () => {
    const res = await fetchWithTimeout(url, init);
    if (res.ok) return (await res.json()) as T;

    const body = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new PermanentError(`Instagram auth error (${res.status}): ${body}`);
    }
    if (isRetryableStatus(res.status)) {
      throw new RetryableError(`Instagram API error (${res.status}): ${body}`, res.status);
    }
    throw new PermanentError(`Instagram API error (${res.status}): ${body}`);
  });
}

export interface TokenResponse {
  accessToken: string;
  expiresInSeconds: number | null; // null for short-lived tokens
}

/** Step 1 of OAuth: exchange the authorization code for a short-lived token. */
export async function exchangeCodeForToken(code: string): Promise<{ accessToken: string; instagramUserId: string }> {
  const appId = requireEnv("INSTAGRAM_APP_ID");
  const appSecret = requireEnv("INSTAGRAM_APP_SECRET");
  const redirectUri = requireEnv("INSTAGRAM_REDIRECT_URI");

  const body = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code,
  });

  const res = await fetchWithTimeout(`${OAUTH_BASE}/access_token`, { method: "POST", body });
  if (!res.ok) {
    const text = await res.text();
    throw new PermanentError(`Failed to exchange code: ${text}`);
  }
  const data = (await res.json()) as { access_token: string; user_id: string };
  return { accessToken: data.access_token, instagramUserId: String(data.user_id) };
}

/** Step 2: exchange the short-lived token for a long-lived (60-day) token. */
export async function getLongLivedToken(shortLivedToken: string): Promise<TokenResponse> {
  const appSecret = requireEnv("INSTAGRAM_APP_SECRET");
  const url = new URL(`${GRAPH_BASE}/access_token`);
  url.searchParams.set("grant_type", "ig_exchange_token");
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("access_token", shortLivedToken);

  const data = await graphRequest<{ access_token: string; expires_in: number }>(url.toString());
  return { accessToken: data.access_token, expiresInSeconds: data.expires_in };
}

/** Refresh a long-lived token before it expires (must be at least 24h old, not yet expired). */
export async function refreshLongLivedToken(currentToken: string): Promise<TokenResponse> {
  const url = new URL(`${GRAPH_BASE}/refresh_access_token`);
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", currentToken);

  const data = await graphRequest<{ access_token: string; expires_in: number }>(url.toString());
  return { accessToken: data.access_token, expiresInSeconds: data.expires_in };
}

export async function getMe(accessToken: string): Promise<{ id: string; username: string }> {
  const url = new URL(`${GRAPH_BASE}/me`);
  url.searchParams.set("fields", "id,username");
  url.searchParams.set("access_token", accessToken);
  return graphRequest(url.toString());
}

export interface InstagramMediaItem {
  id: string;
  caption?: string;
  media_type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";
  media_product_type?: "REELS" | "FEED" | "STORY" | "AD";
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp: string;
  like_count?: number;
  comments_count?: number;
  username?: string;
}

interface Paged<T> {
  data: T[];
  paging?: { cursors?: { after?: string }; next?: string };
}

const MEDIA_FIELDS =
  "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,username";

/** Fetches one page of media for the given IG user. Pass `after` to page forward. */
export async function getMediaPage(
  igUserId: string,
  accessToken: string,
  after?: string
): Promise<Paged<InstagramMediaItem>> {
  const url = new URL(`${GRAPH_BASE}/${igUserId}/media`);
  url.searchParams.set("fields", MEDIA_FIELDS);
  url.searchParams.set("access_token", accessToken);
  url.searchParams.set("limit", "50");
  if (after) url.searchParams.set("after", after);
  return graphRequest(url.toString());
}

/** Fetches all media pages up to `maxPages` (guards against runaway pagination). */
export async function getAllMedia(
  igUserId: string,
  accessToken: string,
  maxPages = 20
): Promise<InstagramMediaItem[]> {
  const all: InstagramMediaItem[] = [];
  let after: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const result = await getMediaPage(igUserId, accessToken, after);
    all.push(...result.data);
    after = result.paging?.cursors?.after;
    if (!after || result.data.length === 0) break;
  }
  return all;
}

export function isReel(item: InstagramMediaItem): boolean {
  return item.media_type === "VIDEO" && item.media_product_type === "REELS";
}

export interface MediaInsights {
  reach?: number;
  views?: number;
  shares?: number;
  saved?: number;
  comments?: number;
  likes?: number;
}

const INSIGHT_METRICS = "reach,views,shares,saved,comments,likes";

/**
 * Fetches media-level insights. Returns null (not a throw) on failure so a
 * missing insight never fails the whole media sync — caller should log and
 * continue, per the "metrics are optional" design requirement.
 */
export async function getMediaInsights(mediaId: string, accessToken: string): Promise<MediaInsights | null> {
  try {
    const url = new URL(`${GRAPH_BASE}/${mediaId}/insights`);
    url.searchParams.set("metric", INSIGHT_METRICS);
    url.searchParams.set("access_token", accessToken);
    const data = await graphRequest<{ data: Array<{ name: string; values: Array<{ value: number }> }> }>(
      url.toString()
    );
    const insights: MediaInsights = {};
    for (const metric of data.data) {
      const value = metric.values[0]?.value;
      if (typeof value === "number") {
        (insights as Record<string, number>)[metric.name] = value;
      }
    }
    return insights;
  } catch (err) {
    logger.warn("Media insights request failed; continuing without insights", {
      mediaId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export interface InstagramComment {
  id: string;
  text: string;
  username?: string;
  timestamp: string;
  like_count?: number;
  hidden?: boolean;
}

export async function getCommentsPage(
  mediaId: string,
  accessToken: string,
  after?: string
): Promise<Paged<InstagramComment>> {
  const url = new URL(`${GRAPH_BASE}/${mediaId}/comments`);
  url.searchParams.set("fields", "id,text,username,timestamp,like_count,hidden");
  url.searchParams.set("access_token", accessToken);
  url.searchParams.set("limit", "50");
  if (after) url.searchParams.set("after", after);
  return graphRequest(url.toString());
}

export async function getAllComments(
  mediaId: string,
  accessToken: string,
  maxPages = 20
): Promise<InstagramComment[]> {
  const all: InstagramComment[] = [];
  let after: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const result = await getCommentsPage(mediaId, accessToken, after);
    all.push(...result.data);
    after = result.paging?.cursors?.after;
    if (!after || result.data.length === 0) break;
  }
  return all;
}

/** Verifies the X-Hub-Signature-256 header Meta sends on webhook deliveries. */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const appSecret = requireEnv("INSTAGRAM_APP_SECRET_WEBHOOK");
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const provided = signatureHeader.slice("sha256=".length);

  const expectedBuf = Buffer.from(expected, "hex");
  const providedBuf = Buffer.from(provided, "hex");
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
