import { describe, expect, it } from "vitest";
import {
  DEFAULT_INBOX_FILTERS,
  SORT_IDS,
  SORT_LABELS,
  hasAdvancedFilters,
  inboxQuery,
  isFiltered,
  parseInboxFilters,
} from "./filters";

describe("parseInboxFilters", () => {
  it("defaults to every stage, every temperature, newest first, page one", () => {
    expect(parseInboxFilters({})).toEqual(DEFAULT_INBOX_FILTERS);
  });

  it("reads valid values in any letter case", () => {
    expect(
      parseInboxFilters({ status: "quoted", material: "Frozen", load: "part_load", quoted: "Yes", sort: "PICKUP", q: "  mumbai ", page: "3" }),
    ).toMatchObject({ status: "QUOTED", material: "FROZEN", loadType: "PART_LOAD", quoted: "YES", sort: "pickup", q: "mumbai", page: 3 });
  });

  it("ignores values it does not recognise", () => {
    expect(
      parseInboxFilters({ status: "deleted", material: "lukewarm", load: "half", quoted: "maybe", sort: "random", origin: "Atlantis", from: "yesterday", page: "-2" }),
    ).toEqual(DEFAULT_INBOX_FILTERS);
    expect(parseInboxFilters({ page: "abc" }).page).toBe(1);
    expect(parseInboxFilters({ page: "0" }).page).toBe(1);
  });

  it("accepts real states and calendar dates", () => {
    expect(
      parseInboxFilters({ origin: "Punjab", destination: "Maharashtra", from: "2026-10-01", to: "2026-10-31", pickup_from: "2026-11-01", pickup_to: "2026-11-30" }),
    ).toMatchObject({
      originState: "Punjab",
      destinationState: "Maharashtra",
      from: "2026-10-01",
      to: "2026-10-31",
      pickupFrom: "2026-11-01",
      pickupTo: "2026-11-30",
    });
    expect(parseInboxFilters({ from: "2026-02-30" }).from).toBe("");
  });

  it("puts a back-to-front date range the right way round", () => {
    expect(parseInboxFilters({ from: "2026-10-31", to: "2026-10-01" })).toMatchObject({ from: "2026-10-01", to: "2026-10-31" });
  });

  it("takes the first value when a parameter is repeated", () => {
    expect(parseInboxFilters({ status: ["new", "lost"], q: ["a", "b"] })).toMatchObject({
      status: "NEW",
      q: "a",
    });
  });

  it("caps the search text length", () => {
    expect(parseInboxFilters({ q: "x".repeat(500) }).q).toHaveLength(100);
  });
});

describe("inboxQuery", () => {
  it("is empty when everything is at its default", () => {
    expect(inboxQuery(DEFAULT_INBOX_FILTERS)).toBe("");
  });

  it("includes only what differs from the defaults", () => {
    expect(inboxQuery({ status: "NEW" })).toBe("?status=new");
    expect(inboxQuery({ material: "CHILLED", q: "navi mumbai", page: 2 })).toBe(
      "?material=chilled&q=navi+mumbai&page=2",
    );
    expect(inboxQuery({ loadType: "PART_LOAD", quoted: "NO", sort: "oldest" })).toBe("?load=part_load&quoted=no&sort=oldest");
  });

  it("round-trips through parseInboxFilters", () => {
    const filters = {
      ...DEFAULT_INBOX_FILTERS,
      status: "QUOTED" as const,
      material: "AMBIENT" as const,
      loadType: "FULL_LOAD" as const,
      quoted: "YES" as const,
      originState: "Tamil Nadu",
      destinationState: "Delhi",
      from: "2026-10-01",
      to: "2026-10-09",
      pickupFrom: "2026-10-10",
      pickupTo: "",
      sort: "pickup" as const,
      q: "a&b=c",
      page: 4,
    };
    const params = Object.fromEntries(new URLSearchParams(inboxQuery(filters)));
    expect(parseInboxFilters(params)).toEqual(filters);
  });
});

describe("filter flags", () => {
  it("knows when the advanced panel holds something", () => {
    expect(hasAdvancedFilters(DEFAULT_INBOX_FILTERS)).toBe(false);
    expect(hasAdvancedFilters({ ...DEFAULT_INBOX_FILTERS, q: "x", material: "FROZEN" })).toBe(false);
    expect(hasAdvancedFilters({ ...DEFAULT_INBOX_FILTERS, pickupTo: "2026-12-01" })).toBe(true);
    expect(hasAdvancedFilters({ ...DEFAULT_INBOX_FILTERS, sort: "oldest" })).toBe(true);
  });

  it("knows when the list is narrowed beyond the status tab", () => {
    expect(isFiltered(DEFAULT_INBOX_FILTERS)).toBe(false);
    expect(isFiltered({ ...DEFAULT_INBOX_FILTERS, status: "NEW" })).toBe(false);
    expect(isFiltered({ ...DEFAULT_INBOX_FILTERS, q: "jaipur" })).toBe(true);
    expect(isFiltered({ ...DEFAULT_INBOX_FILTERS, originState: "Punjab" })).toBe(true);
  });
});

describe("the date filter and sort", () => {
  it("keep their addresses from when requests had only a pickup date", () => {
    // Saved links and bookmarks carry these names; the range now covers the delivery date too.
    const filters = parseInboxFilters({ pickup_from: "2026-12-07", pickup_to: "2026-12-09", sort: "pickup" });
    expect(filters).toMatchObject({ pickupFrom: "2026-12-07", pickupTo: "2026-12-09", sort: "pickup" });
    expect(inboxQuery(filters)).toBe("?pickup_from=2026-12-07&pickup_to=2026-12-09&sort=pickup");
  });

  it("puts a back-to-front range the right way round", () => {
    expect(parseInboxFilters({ pickup_from: "2026-12-09", pickup_to: "2026-12-07" })).toMatchObject({
      pickupFrom: "2026-12-07",
      pickupTo: "2026-12-09",
    });
  });

  it("names the sort for both dates it goes by", () => {
    expect(SORT_LABELS.pickup).toBe("Pickup or delivery date");
    expect(Object.keys(SORT_LABELS).sort()).toEqual([...SORT_IDS].sort());
  });

  it("counts as an advanced filter from either end", () => {
    expect(hasAdvancedFilters({ ...DEFAULT_INBOX_FILTERS, pickupFrom: "2026-12-07" })).toBe(true);
    expect(isFiltered({ ...DEFAULT_INBOX_FILTERS, pickupTo: "2026-12-09" })).toBe(true);
  });
});

describe("board view", () => {
  it("is read from the URL and kept in links", () => {
    expect(parseInboxFilters({ view: "board" }).view).toBe("board");
    expect(parseInboxFilters({ view: "grid" }).view).toBe("list");
    expect(inboxQuery({ ...DEFAULT_INBOX_FILTERS, view: "board", q: "pune" })).toBe("?q=pune&view=board");
    expect(inboxQuery({ ...DEFAULT_INBOX_FILTERS, view: "list" })).toBe("");
  });

  it("does not count as a filter", () => {
    expect(isFiltered({ ...DEFAULT_INBOX_FILTERS, view: "board" })).toBe(false);
  });
});

describe("rows per page", () => {
  it("accepts the offered sizes and keeps the default out of the address", () => {
    expect(parseInboxFilters({ size: "50" }).size).toBe(50);
    expect(parseInboxFilters({ size: "37" }).size).toBe(25);
    expect(inboxQuery({ ...DEFAULT_INBOX_FILTERS, size: 100, page: 2 })).toBe("?page=2&size=100");
    expect(inboxQuery({ ...DEFAULT_INBOX_FILTERS, size: 25 })).toBe("");
  });
});

describe("brought by", () => {
  it("reads a promo code or 'none' and keeps it in links", () => {
    expect(parseInboxFilters({ by: "priya" }).referrer).toBe("PRIYA");
    expect(parseInboxFilters({ by: "None" }).referrer).toBe("NONE");
    expect(inboxQuery({ ...DEFAULT_INBOX_FILTERS, referrer: "PRIYA" })).toBe("?by=priya");
  });

  it("ignores anything that cannot be a code, and counts as an advanced filter", () => {
    expect(parseInboxFilters({ by: "not a code" }).referrer).toBe("");
    expect(hasAdvancedFilters({ ...DEFAULT_INBOX_FILTERS, referrer: "NONE" })).toBe(true);
  });
});
