import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { isReel, getAllMedia, type InstagramMediaItem } from "@/lib/instagram";

const baseItem: InstagramMediaItem = {
  id: "1",
  media_type: "VIDEO",
  media_product_type: "REELS",
  timestamp: "2026-08-01T00:00:00Z",
};

describe("isReel", () => {
  it("accepts VIDEO + REELS", () => {
    expect(isReel(baseItem)).toBe(true);
  });

  it("rejects plain videos that are not Reels", () => {
    expect(isReel({ ...baseItem, media_product_type: "FEED" })).toBe(false);
  });

  it("rejects images", () => {
    expect(isReel({ ...baseItem, media_type: "IMAGE", media_product_type: "REELS" })).toBe(false);
  });

  it("rejects carousels", () => {
    expect(isReel({ ...baseItem, media_type: "CAROUSEL_ALBUM" })).toBe(false);
  });
});

describe("getAllMedia pagination", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.INSTAGRAM_APP_SECRET = "test-secret";
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("follows cursors across multiple pages and stops when there's no next cursor", async () => {
    const page1 = {
      data: [{ ...baseItem, id: "1" }],
      paging: { cursors: { after: "CURSOR_A" } },
    };
    const page2 = {
      data: [{ ...baseItem, id: "2" }],
      paging: {},
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(page1), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(page2), { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const results = await getAllMedia("igUser123", "token123");

    expect(results.map((r) => r.id)).toEqual(["1", "2"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // second call should include the "after" cursor from page 1
    const secondCallUrl = fetchMock.mock.calls[1]![0] as string;
    expect(secondCallUrl).toContain("after=CURSOR_A");
  });

  it("stops at maxPages even if a next cursor is still present", async () => {
    const infinitePage = {
      data: [{ ...baseItem, id: "x" }],
      paging: { cursors: { after: "ALWAYS_MORE" } },
    };
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(infinitePage), { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const results = await getAllMedia("igUser123", "token123", 3);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(results).toHaveLength(3);
  });
});
