import { NextRequest, NextResponse } from "next/server";
import { listRecentJobs, listRecentMediaErrors } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const onlyFailed = searchParams.get("onlyFailed") === "true";
  const limit = Math.min(Number(searchParams.get("limit")) || 50, 200);

  const [jobs, mediaErrors] = await Promise.all([
    listRecentJobs(limit, onlyFailed),
    listRecentMediaErrors(limit),
  ]);

  return NextResponse.json({ jobs, mediaErrors });
}
