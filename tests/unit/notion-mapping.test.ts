import { describe, it, expect } from "vitest";
import { buildReelProperties } from "@/lib/notion";
import type { InstagramMediaItem, MediaInsights } from "@/lib/instagram";

const item: InstagramMediaItem = {
  id: "17901234567890123",
  caption: "Product demo caption",
  media_type: "VIDEO",
  media_product_type: "REELS",
  permalink: "https://instagram.com/reel/abc",
  media_url: "https://example.com/video.mp4",
  timestamp: "2026-08-13T10:00:00Z",
  like_count: 25,
  comments_count: 4,
};

describe("buildReelProperties", () => {
  it("uses the Instagram media ID as the stored idempotency key, not caption/URL", () => {
    const props = buildReelProperties(item, null) as Record<string, any>;
    expect(props["Instagram Media ID"].rich_text[0].text.content).toBe(item.id);
  });

  it("falls back to media like/comment counts when insights are unavailable", () => {
    const props = buildReelProperties(item, null) as Record<string, any>;
    expect(props.Likes.number).toBe(25);
    expect(props.Comments.number).toBe(4);
    expect(props.Views).toBeUndefined();
  });

  it("prefers Insights API values over the media object's counts when both exist", () => {
    const insights: MediaInsights = { likes: 100, comments: 10, views: 900, reach: 700, shares: 5, saved: 3 };
    const props = buildReelProperties(item, insights) as Record<string, any>;
    expect(props.Likes.number).toBe(100);
    expect(props.Comments.number).toBe(10);
    expect(props.Views.number).toBe(900);
    expect(props.Reach.number).toBe(700);
    expect(props.Shares.number).toBe(5);
    expect(props.Saves.number).toBe(3);
  });

  it("always sets Sync Status to Imported and clears any prior Error text", () => {
    const props = buildReelProperties(item, null) as Record<string, any>;
    expect(props["Sync Status"].select.name).toBe("Imported");
    expect(props.Error.rich_text).toEqual([]);
  });
});
