import { describe, expect, it } from "vitest";
import { chartStart, greeting, monthlyVolumes, niceCeiling, overviewTotals, statusCounts } from "./summary";

describe("chartStart", () => {
  it("is the first day of the month five months back", () => {
    expect(chartStart("2026-12-08")).toBe("2026-07-01");
    expect(chartStart("2026-12-31")).toBe("2026-07-01");
  });

  it("crosses into the year before", () => {
    expect(chartStart("2027-02-10")).toBe("2026-09-01");
    expect(chartStart("2027-01-01", 3)).toBe("2026-11-01");
  });
});

describe("monthlyVolumes", () => {
  it("lists every month, the empty ones too, oldest first", () => {
    const months = monthlyVolumes([], "2026-12-08");
    expect(months.map((month) => month.key)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(months.map((month) => month.label)).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    expect(months[5].name).toBe("December 2026");
    expect(months.every((month) => month.total === 0)).toBe(true);
  });

  it("counts requests by month and temperature band", () => {
    const months = monthlyVolumes(
      [
        { createdAt: new Date("2026-12-01T06:00:00Z"), material: "FROZEN" },
        { createdAt: new Date("2026-12-05T06:00:00Z"), material: "FROZEN" },
        { createdAt: new Date("2026-12-07T06:00:00Z"), material: "CHILLED" },
        { createdAt: new Date("2026-10-15T06:00:00Z"), material: "AMBIENT" },
      ],
      "2026-12-08",
    );
    expect(months[5]).toMatchObject({ counts: { FROZEN: 2, CHILLED: 1, AMBIENT: 0 }, total: 3 });
    expect(months[3]).toMatchObject({ counts: { FROZEN: 0, CHILLED: 0, AMBIENT: 1 }, total: 1 });
  });

  it("puts a request in the month it was in India", () => {
    // 30 Nov, 7 pm UTC is already 1 Dec, 12:30 am in India.
    const months = monthlyVolumes([{ createdAt: new Date("2026-11-30T19:00:00Z"), material: "FROZEN" }], "2026-12-08");
    expect(months[4].total).toBe(0);
    expect(months[5].total).toBe(1);
  });

  it("leaves out anything older than the chart", () => {
    const months = monthlyVolumes([{ createdAt: new Date("2026-06-30T12:00:00Z"), material: "FROZEN" }], "2026-12-08");
    expect(months.reduce((sum, month) => sum + month.total, 0)).toBe(0);
  });
});

describe("niceCeiling", () => {
  it("rounds a count up to a tidy axis top", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 23, 41, 99, 100, 180].map(niceCeiling)).toEqual([
      1, 1, 2, 4, 4, 5, 10, 10, 10, 20, 40, 50, 100, 100, 200,
    ]);
  });
});

describe("statusCounts and overviewTotals", () => {
  it("fills in the stages nothing is in, and leaves spam out", () => {
    expect(
      statusCounts([
        { status: "NEW", count: 2 },
        { status: "QUOTED", count: 3 },
        { status: "SPAM", count: 7 },
      ]),
    ).toEqual({ NEW: 2, CONTACTED: 0, QUOTED: 3, COMPLETED: 0, LOST: 0 });
  });

  it("adds the tiles up", () => {
    expect(overviewTotals({ NEW: 2, CONTACTED: 1, QUOTED: 3, COMPLETED: 12, LOST: 4 })).toEqual({
      active: 6,
      awaitingQuote: 3,
      booked: 3,
      delivered: 12,
      all: 22,
    });
  });

  it("is all zeros for a new client", () => {
    expect(overviewTotals(statusCounts([]))).toEqual({ active: 0, awaitingQuote: 0, booked: 0, delivered: 0, all: 0 });
  });
});

describe("greeting", () => {
  it("goes by the clock in India", () => {
    // India is 5:30 ahead of UTC.
    expect(greeting(new Date("2026-12-08T00:00:00Z"))).toBe("Good morning"); // 5:30 am
    expect(greeting(new Date("2026-12-08T06:29:00Z"))).toBe("Good morning"); // 11:59 am
    expect(greeting(new Date("2026-12-08T06:30:00Z"))).toBe("Good afternoon"); // 12:00 pm
    expect(greeting(new Date("2026-12-08T11:30:00Z"))).toBe("Good evening"); // 5:00 pm
    expect(greeting(new Date("2026-12-08T20:00:00Z"))).toBe("Good evening"); // 1:30 am
  });
});
