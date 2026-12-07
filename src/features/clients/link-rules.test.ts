import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  INVITE_LINK_DAYS,
  MAX_OPEN_LINKS,
  RESET_LINK_MINUTES,
  describeLinkLifetime,
  linkExpiry,
  linkLifetimeMs,
  linkPurposeFor,
  linksToRetire,
  looksLikeToken,
} from "./link-rules";

describe("linkPurposeFor", () => {
  it("invites an account that has no password yet, however often it asks", () => {
    expect(linkPurposeFor({ hasPassword: false })).toBe("INVITE");
  });

  it("sends a reset once the account has a password", () => {
    expect(linkPurposeFor({ hasPassword: true })).toBe("RESET");
  });
});

describe("link lifetimes", () => {
  const now = new Date("2026-12-07T06:30:00.000Z");

  it("keeps an invitation open for 7 days", () => {
    expect(INVITE_LINK_DAYS).toBe(7);
    expect(linkLifetimeMs("INVITE")).toBe(7 * 24 * 60 * 60 * 1000);
    expect(linkExpiry("INVITE", now).toISOString()).toBe("2026-12-14T06:30:00.000Z");
    expect(describeLinkLifetime("INVITE")).toBe("7 days");
  });

  it("keeps a reset open for 30 minutes", () => {
    expect(RESET_LINK_MINUTES).toBe(30);
    expect(linkLifetimeMs("RESET")).toBe(30 * 60 * 1000);
    expect(linkExpiry("RESET", now).toISOString()).toBe("2026-12-07T07:00:00.000Z");
    expect(describeLinkLifetime("RESET")).toBe("30 minutes");
  });

  it("does not change the date it was given", () => {
    linkExpiry("INVITE", now);
    expect(now.toISOString()).toBe("2026-12-07T06:30:00.000Z");
  });
});

describe("looksLikeToken", () => {
  it("accepts 32 random bytes written as base64url", () => {
    for (let i = 0; i < 20; i += 1) {
      expect(looksLikeToken(randomBytes(32).toString("base64url"))).toBe(true);
    }
  });

  it("refuses anything else without a lookup", () => {
    expect(looksLikeToken("")).toBe(false);
    expect(looksLikeToken("abc")).toBe(false);
    expect(looksLikeToken("a".repeat(42))).toBe(false);
    expect(looksLikeToken("a".repeat(44))).toBe(false);
    expect(looksLikeToken(`${"a".repeat(42)}+`)).toBe(false);
    expect(looksLikeToken(`${"a".repeat(42)} `)).toBe(false);
    expect(looksLikeToken(undefined)).toBe(false);
    expect(looksLikeToken(null)).toBe(false);
    expect(looksLikeToken(["a".repeat(43)])).toBe(false);
  });
});

describe("linksToRetire", () => {
  it("retires nothing while the address is under the limit", () => {
    expect(MAX_OPEN_LINKS).toBe(5);
    for (const open of [0, 1, 4]) expect(linksToRetire(open)).toBe(0);
  });

  it("makes room for exactly one more at the limit", () => {
    expect(linksToRetire(5)).toBe(1);
    // More than the limit should not happen, but the count still ends up at it.
    expect(linksToRetire(7)).toBe(3);
  });
});
