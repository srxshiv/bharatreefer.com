import { describe, expect, it } from "vitest";
import {
  DEDICATED_QUOTED_HINT,
  QUOTE_STATUSES,
  STATUS_HINTS,
  isQuoteStatus,
  missingForQuoted,
  quotedRequirementsMessage,
  statusHint,
} from "./status";

const request = { dedicated: false, quotedAmount: 48_500, pickupDate: null, deliveryDate: null };

describe("missingForQuoted", () => {
  it("needs a price and at least one of the two dates", () => {
    expect(missingForQuoted({ ...request, quotedAmount: null })).toEqual(["price", "date"]);
    expect(missingForQuoted(request)).toEqual(["date"]);
    expect(missingForQuoted({ ...request, quotedAmount: null, deliveryDate: "2026-12-09" })).toEqual(["price"]);
  });

  it("is satisfied by either date", () => {
    expect(missingForQuoted({ ...request, pickupDate: "2026-12-09" })).toEqual([]);
    expect(missingForQuoted({ ...request, deliveryDate: "2026-12-09" })).toEqual([]);
    expect(missingForQuoted({ ...request, pickupDate: "2026-12-08", deliveryDate: "2026-12-09" })).toEqual([]);
  });

  it("takes dates as the database stores them too", () => {
    expect(missingForQuoted({ ...request, deliveryDate: new Date("2026-12-09T00:00:00Z") })).toEqual([]);
  });

  it("does not count an empty date field as a date", () => {
    expect(missingForQuoted({ ...request, pickupDate: "", deliveryDate: "" })).toEqual(["date"]);
  });

  it("asks nothing of a dedicated booking", () => {
    expect(missingForQuoted({ dedicated: true, quotedAmount: null, pickupDate: null, deliveryDate: null })).toEqual([]);
  });
});

describe("quotedRequirementsMessage", () => {
  it("names what is missing", () => {
    expect(quotedRequirementsMessage(["price", "date"])).toBe(
      "Quoted means booked: enter the quote and set a pickup or delivery date first.",
    );
    expect(quotedRequirementsMessage(["price"])).toBe("Quoted means booked: enter the quote first.");
    expect(quotedRequirementsMessage(["date"])).toBe("Quoted means booked: set a pickup or delivery date first.");
  });
});

describe("statusHint", () => {
  it("explains Quoted differently for a dedicated booking, which needs no price or date", () => {
    expect(statusHint("QUOTED")).toBe(STATUS_HINTS.QUOTED);
    expect(statusHint("QUOTED")).toContain("a pickup or delivery date");
    expect(statusHint("QUOTED", true)).toBe(DEDICATED_QUOTED_HINT);
  });

  it("is the same for every other stage", () => {
    for (const status of QUOTE_STATUSES.filter((id) => id !== "QUOTED")) {
      expect(statusHint(status, true)).toBe(STATUS_HINTS[status]);
    }
  });
});

describe("isQuoteStatus", () => {
  it("knows the stages and nothing else", () => {
    expect(isQuoteStatus("QUOTED")).toBe(true);
    expect(isQuoteStatus("quoted")).toBe(false);
    expect(isQuoteStatus("CONFIRMED")).toBe(false);
    expect(isQuoteStatus(null)).toBe(false);
  });
});
