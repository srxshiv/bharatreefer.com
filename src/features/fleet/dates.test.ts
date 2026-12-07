import { describe, expect, it } from "vitest";
import { earliestDate, isDueOrOverdue, shownDay } from "./dates";

const none = { pickupDate: null, deliveryDate: null };

describe("earliestDate", () => {
  it("is the earlier of the two dates, or whichever is known", () => {
    expect(earliestDate({ pickupDate: "2026-12-09", deliveryDate: "2026-12-11" })).toBe("2026-12-09");
    expect(earliestDate({ pickupDate: "2026-12-12", deliveryDate: "2026-12-11" })).toBe("2026-12-11");
    expect(earliestDate({ ...none, pickupDate: "2026-12-09" })).toBe("2026-12-09");
    expect(earliestDate({ ...none, deliveryDate: "2026-12-11" })).toBe("2026-12-11");
    expect(earliestDate(none)).toBeNull();
  });
});

describe("shownDay", () => {
  it("shows the delivery date, or the pickup when there is no delivery date", () => {
    expect(shownDay({ pickupDate: "2026-12-09", deliveryDate: "2026-12-11" })).toEqual({ kind: "delivery", date: "2026-12-11" });
    expect(shownDay({ ...none, pickupDate: "2026-12-09" })).toEqual({ kind: "pickup", date: "2026-12-09" });
    expect(shownDay(none)).toBeNull();
  });
});

describe("isDueOrOverdue", () => {
  const today = "2026-12-09";
  it("flags a load whose first date is today or has passed", () => {
    // Shown as "delivery 11 Dec", but its pickup is today.
    expect(isDueOrOverdue({ pickupDate: "2026-12-09", deliveryDate: "2026-12-11" }, today)).toBe(true);
    expect(isDueOrOverdue({ ...none, deliveryDate: "2026-12-08" }, today)).toBe(true);
    expect(isDueOrOverdue({ ...none, deliveryDate: "2026-12-10" }, today)).toBe(false);
    expect(isDueOrOverdue(none, today)).toBe(false);
  });
});
