import { describe, it, expect, vi, beforeEach } from "vitest";

const queryMock = vi.fn();
const queryOneMock = vi.fn();
const withTransactionMock = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => queryMock(...args),
  queryOne: (...args: unknown[]) => queryOneMock(...args),
  withTransaction: (...args: unknown[]) => withTransactionMock(...args),
}));

vi.mock("@/lib/crypto", () => ({
  encryptToken: (t: string) => `encrypted(${t})`,
}));

import { upsertMedia, recordMetrics } from "@/lib/repo";
import type { InstagramMediaItem } from "@/lib/instagram";

const item: InstagramMediaItem = {
  id: "media-1",
  media_type: "VIDEO",
  media_product_type: "REELS",
  timestamp: "2026-08-13T00:00:00Z",
  like_count: 1,
  comments_count: 0,
};

describe("upsertMedia dedup", () => {
  beforeEach(() => {
    queryMock.mockReset();
    queryOneMock.mockReset();
  });

  it("reports isNew=true when no existing row is found, and upserts by instagram_media_id", async () => {
    queryOneMock.mockResolvedValueOnce(null); // no existing row
    queryMock.mockResolvedValueOnce([]); // insert/upsert

    const result = await upsertMedia("igUser1", item, "notion-page-1");

    expect(result.isNew).toBe(true);
    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("ON CONFLICT (instagram_media_id) DO UPDATE");
    expect(params[0]).toBe("media-1"); // keyed on media ID, not caption/url
  });

  it("reports isNew=false when a row already exists for this media ID", async () => {
    queryOneMock.mockResolvedValueOnce({ id: "row-1" });
    queryMock.mockResolvedValueOnce([]);

    const result = await upsertMedia("igUser1", item, "notion-page-1");

    expect(result.isNew).toBe(false);
  });

  it("running the same sync twice never creates a second record for one media ID", async () => {
    // First run: not found -> created
    queryOneMock.mockResolvedValueOnce(null);
    queryMock.mockResolvedValueOnce([]);
    const first = await upsertMedia("igUser1", item, "notion-page-1");

    // Second run: now found -> updated, not duplicated
    queryOneMock.mockResolvedValueOnce({ id: "row-1" });
    queryMock.mockResolvedValueOnce([]);
    const second = await upsertMedia("igUser1", item, "notion-page-1");

    expect(first.isNew).toBe(true);
    expect(second.isNew).toBe(false);
  });
});

describe("recordMetrics", () => {
  it("updates the media row and inserts a snapshot in a single transaction", async () => {
    const txQuery = vi.fn().mockResolvedValue([]);
    withTransactionMock.mockImplementationOnce(async (fn: (q: typeof txQuery) => Promise<void>) => fn(txQuery));

    await recordMetrics("media-1", { likes: 10, comments: 2, views: 100, reach: 90, shares: 1, saved: 0 });

    expect(withTransactionMock).toHaveBeenCalledTimes(1);
    expect(txQuery).toHaveBeenCalledTimes(2);
    expect(txQuery.mock.calls[0]![0]).toContain("UPDATE instagram_media");
    expect(txQuery.mock.calls[1]![0]).toContain("INSERT INTO instagram_metric_snapshots");
  });
});
