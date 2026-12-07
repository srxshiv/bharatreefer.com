import { describe, expect, it } from "vitest";
import { DEFAULT_INBOX_FILTERS, parseInboxFilters } from "./filters";
import { byEarliestDate, earliestDate, inStatus, matching } from "./matching";

const day = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

describe("matching", () => {
  it("asks for nothing when no filter is set", () => {
    expect(matching(DEFAULT_INBOX_FILTERS)).toEqual({});
  });

  it("applies the plain filters as they are", () => {
    expect(
      matching({ ...DEFAULT_INBOX_FILTERS, material: "FROZEN", loadType: "PART_LOAD", quoted: "NO", originState: "Punjab", referrer: "PRIYA" }),
    ).toEqual({
      material: "FROZEN",
      loadType: "PART_LOAD",
      quotedAmount: null,
      dedicated: false,
      originState: "Punjab",
      referrer: { promoCode: "PRIYA" },
    });
    expect(matching({ ...DEFAULT_INBOX_FILTERS, referrer: "NONE" })).toEqual({ referrerId: null });
  });

  it("leaves dedicated bookings out of \"not quoted yet\": they never get a price", () => {
    expect(matching({ ...DEFAULT_INBOX_FILTERS, quoted: "NO" })).toEqual({ quotedAmount: null, dedicated: false });
    expect(matching({ ...DEFAULT_INBOX_FILTERS, quoted: "YES" })).toEqual({ quotedAmount: { not: null } });
  });

  it("reads the received dates as calendar days in India", () => {
    expect(matching({ ...DEFAULT_INBOX_FILTERS, from: "2026-12-01", to: "2026-12-01" })).toEqual({
      createdAt: { gte: new Date("2026-11-30T18:30:00Z"), lt: new Date("2026-12-01T18:30:00Z") },
    });
  });

  it("finds a date range in the pickup date or the delivery date", () => {
    const range = { gte: day("2026-12-07"), lte: day("2026-12-09") };
    expect(matching({ ...DEFAULT_INBOX_FILTERS, pickupFrom: "2026-12-07", pickupTo: "2026-12-09" })).toEqual({
      AND: [{ OR: [{ pickupDate: range }, { deliveryDate: range }] }],
    });
  });

  it("takes a range open at either end", () => {
    const from = { gte: day("2026-12-07") };
    expect(matching({ ...DEFAULT_INBOX_FILTERS, pickupFrom: "2026-12-07" })).toEqual({
      AND: [{ OR: [{ pickupDate: from }, { deliveryDate: from }] }],
    });
    const until = { lte: day("2026-12-09") };
    expect(matching({ ...DEFAULT_INBOX_FILTERS, pickupTo: "2026-12-09" })).toEqual({
      AND: [{ OR: [{ pickupDate: until }, { deliveryDate: until }] }],
    });
  });

  it("searches the load details and the client's company and addresses too", () => {
    const where = matching({ ...DEFAULT_INBOX_FILTERS, q: "verma" });
    const contains = { contains: "verma", mode: "insensitive" };
    const [search] = where.AND as Array<{ OR: unknown[] }>;
    expect(search.OR).toContainEqual({ reference: contains });
    expect(search.OR).toContainEqual({ companyName: contains });
    expect(search.OR).toContainEqual({ loadDescription: contains });
    expect(search.OR).toContainEqual({
      client: { is: { OR: [{ companyName: contains }, { emails: { some: { email: contains } } }] } },
    });
    // Too few digits to be a phone number.
    expect(search.OR).not.toContainEqual({ phone: expect.anything() });
  });

  it("matches phone numbers on their digits", () => {
    const [search] = matching({ ...DEFAULT_INBOX_FILTERS, q: "98710 94268" }).AND as Array<{ OR: unknown[] }>;
    expect(search.OR).toContainEqual({ phone: { contains: "9871094268" } });
  });

  it("needs the search and the date range to both hold", () => {
    const where = matching({ ...DEFAULT_INBOX_FILTERS, q: "verma", pickupFrom: "2026-12-07", material: "CHILLED" });
    expect(where.material).toBe("CHILLED");
    // Two groups, each an "either of these": a single OR would let one stand in for the other.
    expect(where.AND).toHaveLength(2);
    expect(where.OR).toBeUndefined();
  });

  it("works straight from the address the list is opened with", () => {
    const filters = parseInboxFilters({ pickup_from: "2026-12-09", pickup_to: "2026-12-07", q: " ice cream " });
    const [dates, search] = matching(filters).AND as Array<{ OR: Array<Record<string, unknown>> }>;
    // The range arrives the right way round.
    expect(dates.OR[1]).toEqual({ deliveryDate: { gte: day("2026-12-07"), lte: day("2026-12-09") } });
    expect(search.OR).toContainEqual({ loadDescription: { contains: "ice cream", mode: "insensitive" } });
  });
});

describe("inStatus", () => {
  it("keeps spam out of the list of every stage", () => {
    expect(inStatus("ALL")).toEqual({ status: { not: "SPAM" } });
    expect(inStatus("QUOTED")).toEqual({ status: "QUOTED" });
    expect(inStatus("SPAM")).toEqual({ status: "SPAM" });
  });
});

describe("earliestDate", () => {
  it("is the earlier of the two dates", () => {
    expect(earliestDate({ pickupDate: day("2026-12-08"), deliveryDate: day("2026-12-10") })).toEqual(day("2026-12-08"));
    expect(earliestDate({ pickupDate: day("2026-12-12"), deliveryDate: day("2026-12-10") })).toEqual(day("2026-12-10"));
  });

  it("is the one date a request has, or null with neither", () => {
    expect(earliestDate({ pickupDate: day("2026-12-08"), deliveryDate: null })).toEqual(day("2026-12-08"));
    expect(earliestDate({ pickupDate: null, deliveryDate: day("2026-12-10") })).toEqual(day("2026-12-10"));
    expect(earliestDate({ pickupDate: null, deliveryDate: null })).toBeNull();
  });
});

describe("byEarliestDate", () => {
  const request = (id: string, pickup: string | null, delivery: string | null, createdAt = "2026-12-01T06:00:00Z") => ({
    id,
    pickupDate: pickup ? day(pickup) : null,
    deliveryDate: delivery ? day(delivery) : null,
    createdAt: new Date(createdAt),
  });
  const order = (rows: Array<ReturnType<typeof request>>) => [...rows].sort(byEarliestDate).map((row) => row.id);

  it("puts the soonest date first, whichever kind it is", () => {
    expect(
      order([
        request("pickup-on-12th", "2026-12-12", null),
        request("delivery-on-9th", null, "2026-12-09"),
        request("pickup-on-8th", "2026-12-08", "2026-12-20"),
        request("delivery-on-10th", null, "2026-12-10"),
      ]),
    ).toEqual(["pickup-on-8th", "delivery-on-9th", "delivery-on-10th", "pickup-on-12th"]);
  });

  it("puts requests without a date last", () => {
    expect(
      order([request("undated", null, null), request("far-off", "2027-06-01", null), request("soon", null, "2026-12-08")]),
    ).toEqual(["soon", "far-off", "undated"]);
  });

  it("puts the newest first among requests on the same day, and among the undated", () => {
    expect(
      order([
        request("older", "2026-12-08", null, "2026-12-01T06:00:00Z"),
        request("newer", null, "2026-12-08", "2026-12-02T06:00:00Z"),
        request("undated-older", null, null, "2026-12-01T06:00:00Z"),
        request("undated-newer", null, null, "2026-12-03T06:00:00Z"),
      ]),
    ).toEqual(["newer", "older", "undated-newer", "undated-older"]);
  });
});
