import { describe, expect, it } from "vitest";
import { CLIENT_STATUS_LABELS, byProgress, isPortalStatus, parseStatusChange, stageOf } from "./status";

describe("client wording", () => {
  it("names each stage the way a client reads it", () => {
    expect(CLIENT_STATUS_LABELS).toEqual({
      NEW: "Received",
      CONTACTED: "In review",
      QUOTED: "Booked",
      COMPLETED: "Delivered",
      LOST: "Closed",
    });
  });

  it("has no place for spam", () => {
    expect(isPortalStatus("SPAM")).toBe(false);
    expect(isPortalStatus("QUOTED")).toBe(true);
    expect(isPortalStatus(undefined)).toBe(false);
  });
});

describe("parseStatusChange", () => {
  it("reads the desk's own stage names", () => {
    expect(parseStatusChange("Status changed from New to Contacted")).toEqual({ from: "NEW", to: "CONTACTED" });
    expect(parseStatusChange("Status changed from Quoted to Completed")).toEqual({ from: "QUOTED", to: "COMPLETED" });
    expect(parseStatusChange("Status changed from Contacted to Lost")).toEqual({ from: "CONTACTED", to: "LOST" });
  });

  it("drops a change into or out of spam", () => {
    expect(parseStatusChange("Status changed from New to Spam")).toBeNull();
    expect(parseStatusChange("Status changed from Spam to New")).toBeNull();
  });

  it("drops anything that is not a status change in the expected words", () => {
    expect(parseStatusChange("Status changed from New to Booked")).toBeNull();
    expect(parseStatusChange("status changed from New to Contacted")).toBeNull();
    expect(parseStatusChange("Status changed from New to Contacted by Priya")).toBeNull();
    expect(parseStatusChange("Priya: Status changed from New to Contacted")).toBeNull();
    expect(parseStatusChange("Called the customer, wants it cheaper")).toBeNull();
    expect(parseStatusChange("")).toBeNull();
  });
});

describe("stageOf", () => {
  const waiting = { deliveredAt: null, onTrip: false };
  const rolling = { deliveredAt: null, onTrip: true };
  const done = { deliveredAt: new Date("2026-12-08T10:00:00Z"), onTrip: false };

  it("follows the status when nothing is booked yet, or all is over", () => {
    expect(stageOf("NEW", [])).toBe("received");
    expect(stageOf("CONTACTED", [])).toBe("review");
    expect(stageOf("COMPLETED", [done])).toBe("delivered");
    expect(stageOf("LOST", [])).toBe("closed");
  });

  it("splits Booked by what its trucks are doing", () => {
    expect(stageOf("QUOTED", [])).toBe("booked");
    expect(stageOf("QUOTED", [waiting])).toBe("truck");
    expect(stageOf("QUOTED", [waiting, rolling])).toBe("road");
  });

  it("is part delivered once one truck has delivered and the request is still open", () => {
    expect(stageOf("QUOTED", [done])).toBe("part");
    expect(stageOf("QUOTED", [done, rolling])).toBe("part");
  });

  it("ignores trucks on a request that is not booked", () => {
    expect(stageOf("NEW", [rolling])).toBe("received");
    expect(stageOf("LOST", [done])).toBe("closed");
  });
});

describe("byProgress", () => {
  it("puts the loads nearest to delivery first and keeps the order of equals", () => {
    const sorted = byProgress([
      { id: "a", stage: "received" },
      { id: "b", stage: "booked" },
      { id: "c", stage: "road" },
      { id: "d", stage: "booked" },
      { id: "e", stage: "truck" },
      { id: "f", stage: "part" },
      { id: "g", stage: "review" },
    ] as const);
    expect(sorted.map((request) => request.id)).toEqual(["c", "f", "e", "b", "d", "g", "a"]);
  });
});
