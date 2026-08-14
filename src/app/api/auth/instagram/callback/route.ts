import { NextRequest, NextResponse } from "next/server";
import { exchangeCodeForToken, getLongLivedToken, getMe } from "@/lib/instagram";
import { upsertAccount } from "@/lib/repo";
import { syncNewMedia } from "@/lib/sync";
import { logger } from "@/lib/logger";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const cookieState = req.cookies.get("ig_oauth_state")?.value;
  const error = searchParams.get("error");

  if (error) {
    return NextResponse.redirect(new URL(`/connect?error=${encodeURIComponent(error)}`, req.url));
  }
  if (!code || !state || !cookieState || state !== cookieState) {
    return NextResponse.json({ error: "Invalid or missing OAuth state" }, { status: 400 });
  }

  try {
    const { accessToken: shortLived, instagramUserId } = await exchangeCodeForToken(code);
    const longLived = await getLongLivedToken(shortLived);
    const me = await getMe(longLived.accessToken);

    const account = await upsertAccount({
      instagramUserId,
      username: me.username,
      accessToken: longLived.accessToken,
      expiresInSeconds: longLived.expiresInSeconds,
    });

    // Kick off the initial historical import synchronously for a fast first
    // page load. For accounts with a lot of media, consider queuing this
    // instead so the redirect doesn't wait on a long-running import.
    const summary = await syncNewMedia(account).catch((err) => {
      logger.error("Initial sync after connect failed", {
        accountId: account.id,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    });

    const response = NextResponse.redirect(
      new URL(`/connect/success?imported=${summary?.created ?? 0}`, req.url)
    );
    response.cookies.delete("ig_oauth_state");
    return response;
  } catch (err) {
    logger.error("Instagram OAuth callback failed", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Failed to complete Instagram connection" }, { status: 500 });
  }
}
