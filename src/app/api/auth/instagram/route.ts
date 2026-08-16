import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";

// In production, persist `state` server-side (e.g. a short-lived signed
// cookie) and verify it in the callback to prevent CSRF on the OAuth flow.
//
// This route MUST be dynamic: it generates a fresh random `state` and sets
// a fresh cookie on every single request. Without this, Next.js/Vercel can
// treat it as a static/cacheable response (no dynamic APIs are read), which
// causes the CDN to serve a stale cached redirect + stale/missing cookie to
// every visitor — breaking the OAuth state check unpredictably.
export const dynamic = "force-dynamic";

export async function GET() {
  const appId = process.env.INSTAGRAM_APP_ID;
  const redirectUri = process.env.INSTAGRAM_REDIRECT_URI;
  const scopes = process.env.INSTAGRAM_SCOPES;
  if (!appId || !redirectUri || !scopes) {
    return NextResponse.json({ error: "Instagram OAuth is not configured" }, { status: 500 });
  }

  const state = randomBytes(16).toString("hex");

  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes);
  url.searchParams.set("state", state);

  const response = NextResponse.redirect(url.toString());
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.cookies.set("ig_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
  return response;
}
