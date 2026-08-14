import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/instagram";
import { logger } from "@/lib/logger";

/**
 * Meta's webhook handshake: echoes back `hub.challenge` if `hub.verify_token`
 * matches what you configured in the App Dashboard.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

/**
 * Receives webhook events (e.g. comments, mentions). Treat this as a
 * best-effort, low-latency nudge — NOT the source of truth for "a new Reel
 * was published" (see design doc). It should trigger a targeted re-sync,
 * with the polling jobs as the reliable reconciliation path.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");

  if (!verifyWebhookSignature(rawBody, signature)) {
    logger.warn("Rejected webhook with invalid signature");
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Meta expects a fast 200 response; do heavier work (e.g. queuing a
  // targeted comment re-sync) asynchronously rather than inline here.
  logger.info("Received Instagram webhook event", { payload });

  return NextResponse.json({ ok: true });
}
