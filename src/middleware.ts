import { NextRequest, NextResponse } from "next/server";

/**
 * Gates /admin and /api/admin/* behind HTTP Basic Auth. This is deliberately
 * simple (no session/cookie management) since it's meant for a single
 * operator, not multi-user access — swap in real auth (e.g. NextAuth) if
 * more than one person needs the admin UI, or if you need per-user audit
 * trails.
 */
export function middleware(req: NextRequest) {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;

  if (!username || !password) {
    // Fail closed: if the admin credentials aren't configured, block access
    // entirely rather than leaving the admin surface open.
    return new NextResponse("Admin access is not configured", { status: 503 });
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Basic ")) {
    const decoded = Buffer.from(authHeader.slice("Basic ".length), "base64").toString("utf8");
    const separatorIndex = decoded.indexOf(":");
    const providedUser = decoded.slice(0, separatorIndex);
    const providedPass = decoded.slice(separatorIndex + 1);
    if (providedUser === username && providedPass === password) {
      return NextResponse.next();
    }
  }

  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Admin", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
