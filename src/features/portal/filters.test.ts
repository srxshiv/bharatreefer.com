import { describe, expect, it } from "vitest";
import {
  DEFAULT_PORTAL_FILTERS,
  MAX_SEARCH_LENGTH,
  isNarrowed,
  pageCount,
  parsePortalFilters,
  portalQuery,
  tabSlug,
} from "./filters";

describe("parsePortalFilters", () => {
  it("starts on every request, page one", () => {
    expect(parsePortalFilters({})).toEqual(DEFAULT_PORTAL_FILTERS);
  });

  it("reads the tab in the client's words", () => {
    expect(parsePortalFilters({ status: "received" }).status).toBe("NEW");
    expect(parsePortalFilters({ status: "review" }).status).toBe("CONTACTED");
    expect(parsePortalFilters({ status: "Booked" }).status).toBe("QUOTED");
    expect(parsePortalFilters({ status: "delivered" }).status).toBe("COMPLETED");
    expect(parsePortalFilters({ status: "closed" }).status).toBe("LOST");
  });

  it("has no tab for spam or for the desk's own names", () => {
    expect(parsePortalFilters({ status: "spam" }).status).toBe("ALL");
    expect(parsePortalFilters({ status: "quoted" }).status).toBe("ALL");
    expect(parsePortalFilters({ status: "SPAM" }).status).toBe("ALL");
  });

  it("tidies the search text and keeps it short", () => {
    expect(parsePortalFilters({ q: "  navi   mumbai " }).q).toBe("navi mumbai");
    expect(parsePortalFilters({ q: "x".repeat(500) }).q).toHaveLength(MAX_SEARCH_LENGTH);
  });

  it("falls back to page one for anything that is not a page", () => {
    expect(parsePortalFilters({ page: "3" }).page).toBe(3);
    for (const page of ["0", "-2", "1.5", "abc", "", "99999999"]) expect(parsePortalFilters({ page }).page).toBe(1);
  });

  it("takes the first of a repeated parameter", () => {
    expect(parsePortalFilters({ status: ["booked", "closed"], q: ["pune", "delhi"], page: ["2", "9"] })).toEqual({
      status: "QUOTED",
      q: "pune",
      page: 2,
    });
  });
});

describe("portalQuery", () => {
  it("is empty for the defaults", () => {
    expect(portalQuery(DEFAULT_PORTAL_FILTERS)).toBe("");
  });

  it("writes only what differs from the defaults", () => {
    expect(portalQuery({ status: "QUOTED", q: "", page: 1 })).toBe("?status=booked");
    expect(portalQuery({ status: "ALL", q: "navi mumbai", page: 2 })).toBe("?q=navi+mumbai&page=2");
  });

  it("reads back what it wrote", () => {
    const filters = { status: "COMPLETED", q: "BR-7K3 & co", page: 4 } as const;
    const params = Object.fromEntries(new URLSearchParams(portalQuery(filters)));
    expect(parsePortalFilters(params)).toEqual(filters);
  });
});

describe("helpers", () => {
  it("names the tab for the search form", () => {
    expect(tabSlug("ALL")).toBe("");
    expect(tabSlug("QUOTED")).toBe("booked");
  });

  it("knows when the list is narrowed", () => {
    expect(isNarrowed(DEFAULT_PORTAL_FILTERS)).toBe(false);
    expect(isNarrowed({ ...DEFAULT_PORTAL_FILTERS, q: "pune" })).toBe(true);
    expect(isNarrowed({ ...DEFAULT_PORTAL_FILTERS, status: "LOST" })).toBe(true);
    expect(isNarrowed({ ...DEFAULT_PORTAL_FILTERS, page: 2 })).toBe(true);
  });

  it("counts pages, never fewer than one", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(10)).toBe(1);
    expect(pageCount(11)).toBe(2);
    expect(pageCount(25, 12)).toBe(3);
  });
});
