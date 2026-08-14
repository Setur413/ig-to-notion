import { describe, it, expect } from "vitest";
import { isTokenNearExpiry, needsReconnect } from "@/lib/admin";

describe("isTokenNearExpiry", () => {
  it("returns false when there's no expiry recorded", () => {
    expect(isTokenNearExpiry(null)).toBe(false);
  });

  it("returns true for a date in the past", () => {
    expect(isTokenNearExpiry(new Date(Date.now() - 1000).toISOString())).toBe(true);
  });

  it("returns true when within the default 7-day threshold", () => {
    const in3Days = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    expect(isTokenNearExpiry(in3Days)).toBe(true);
  });

  it("returns false when comfortably beyond the threshold", () => {
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    expect(isTokenNearExpiry(in30Days)).toBe(false);
  });
});

describe("needsReconnect", () => {
  it("flags any non-connected status regardless of expiry", () => {
    expect(needsReconnect({ connection_status: "expired", token_expires_at: null })).toBe(true);
    expect(needsReconnect({ connection_status: "revoked", token_expires_at: null })).toBe(true);
    expect(needsReconnect({ connection_status: "error", token_expires_at: null })).toBe(true);
  });

  it("does not flag a connected account with a healthy token", () => {
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    expect(needsReconnect({ connection_status: "connected", token_expires_at: in30Days })).toBe(false);
  });

  it("flags a connected account whose token is about to expire", () => {
    const in2Days = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    expect(needsReconnect({ connection_status: "connected", token_expires_at: in2Days })).toBe(true);
  });
});
