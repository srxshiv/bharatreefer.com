import { describe, expect, it } from "vitest";
import { buildTimeline, type TimelineActivity } from "./timeline";
import { buildTracker, type TrackerInput, type TrackerTruck } from "./tracker";

const at = (time: string) => new Date(`2026-12-${time}:00Z`);
const created = at("01T04:00");

const change = (from: string, to: string, time: string): TimelineActivity => ({
  type: "STATUS_CHANGE",
  body: `Status changed from ${from} to ${to}`,
  createdAt: at(time),
});

const onTheRoad = (time: string): TimelineActivity => ({
  type: "ASSIGNMENT",
  body: "On the road: 4,000 kg on HR 55 AR 6518",
  createdAt: at(time),
});

const truck = (overrides: Partial<TrackerTruck> = {}): TrackerTruck => ({
  createdAt: at("03T06:00"),
  deliveredAt: null,
  onTrip: false,
  ...overrides,
});

function tracker(input: Partial<TrackerInput> & { activities?: TimelineActivity[] }) {
  const { activities = [], ...rest } = input;
  const base = { status: "NEW" as const, createdAt: created, dedicated: false, trucks: [], ...rest };
  const events = buildTimeline({ createdAt: base.createdAt, viaPortal: false, dedicated: base.dedicated, activities, trucks: [] });
  return buildTracker({ ...base, events });
}

/** "done current upcoming …" for the five steps, in order. */
const states = (result: ReturnType<typeof buildTracker>) => result.steps.map((step) => step.state).join(" ");

describe("buildTracker", () => {
  it("has the five steps in order", () => {
    expect(tracker({}).steps.map((step) => step.label)).toEqual(["Received", "Booked", "Truck allotted", "On the road", "Delivered"]);
  });

  it("starts at Received, with the time it was received", () => {
    const result = tracker({});
    expect(result.stage).toBe("received");
    expect(states(result)).toBe("current upcoming upcoming upcoming upcoming");
    expect(result.steps[0].at).toEqual(created);
    expect(result.closed).toBe(false);
    expect(result.complete).toBe(false);
  });

  it("stays on the first step while in review", () => {
    const result = tracker({ status: "CONTACTED", activities: [change("New", "Contacted", "01T05:00")] });
    expect(result.stage).toBe("review");
    expect(states(result)).toBe("current upcoming upcoming upcoming upcoming");
    expect(result.note).toBe("We are working on your quote.");
  });

  it("moves to Booked with the time it was booked", () => {
    const result = tracker({
      status: "QUOTED",
      activities: [change("New", "Contacted", "01T05:00"), change("Contacted", "Quoted", "02T05:00")],
    });
    expect(states(result)).toBe("done current upcoming upcoming upcoming");
    expect(result.steps[1].at).toEqual(at("02T05:00"));
  });

  it("uses the latest booking when a request was booked twice", () => {
    const result = tracker({
      status: "QUOTED",
      activities: [change("Contacted", "Quoted", "02T05:00"), change("Quoted", "Contacted", "02T06:00"), change("Contacted", "Quoted", "02T09:00")],
    });
    expect(result.steps[1].at).toEqual(at("02T09:00"));
  });

  it("books a dedicated booking from the moment it was entered", () => {
    const result = tracker({ status: "QUOTED", dedicated: true });
    expect(states(result)).toBe("done current upcoming upcoming upcoming");
    expect(result.steps[1].at).toEqual(created);
  });

  it("leaves the booking time out when the timeline does not have it", () => {
    expect(tracker({ status: "QUOTED" }).steps[1].at).toBeNull();
  });

  it("moves to Truck allotted with the first truck's time", () => {
    const result = tracker({
      status: "QUOTED",
      activities: [change("Contacted", "Quoted", "02T05:00")],
      trucks: [truck({ createdAt: at("03T09:00") }), truck({ createdAt: at("03T06:00") })],
    });
    expect(result.stage).toBe("truck");
    expect(states(result)).toBe("done done current upcoming upcoming");
    expect(result.steps[2].at).toEqual(at("03T06:00"));
  });

  it("moves to On the road with the time the first trip started", () => {
    const result = tracker({
      status: "QUOTED",
      activities: [change("Contacted", "Quoted", "02T05:00"), onTheRoad("04T02:00"), onTheRoad("04T08:00")],
      trucks: [truck({ onTrip: true })],
    });
    expect(result.stage).toBe("road");
    expect(states(result)).toBe("done done done current upcoming");
    expect(result.steps[3].at).toEqual(at("04T02:00"));
  });

  it("holds Delivered open while only part of the load has arrived", () => {
    const result = tracker({
      status: "QUOTED",
      activities: [change("Contacted", "Quoted", "02T05:00"), onTheRoad("04T02:00")],
      trucks: [truck({ deliveredAt: at("05T09:00") }), truck({ createdAt: at("05T10:00") })],
    });
    expect(result.stage).toBe("part");
    expect(states(result)).toBe("done done done done current");
    expect(result.steps[4].at).toBeNull();
    expect(result.complete).toBe(false);
  });

  it("finishes at Delivered with the time the request was completed", () => {
    const result = tracker({
      status: "COMPLETED",
      activities: [change("Contacted", "Quoted", "02T05:00"), onTheRoad("04T02:00"), change("Quoted", "Completed", "06T09:00")],
      trucks: [truck({ deliveredAt: at("06T09:00") })],
    });
    expect(states(result)).toBe("done done done done done");
    expect(result.complete).toBe(true);
    expect(result.steps[4].at).toEqual(at("06T09:00"));
  });

  it("falls back to the last delivery when the completion is not in the timeline", () => {
    const result = tracker({
      status: "COMPLETED",
      trucks: [truck({ deliveredAt: at("05T09:00") }), truck({ deliveredAt: at("06T09:00") })],
    });
    expect(result.steps[4].at).toEqual(at("06T09:00"));
  });

  it("gives a request completed by hand, with no trucks, no times it does not know", () => {
    const result = tracker({ status: "COMPLETED" });
    expect(states(result)).toBe("done done done done done");
    expect(result.steps.map((step) => step.at)).toEqual([created, null, null, null, null]);
  });

  it("shows a closed request plainly: received, and nothing after", () => {
    const result = tracker({
      status: "LOST",
      activities: [change("Contacted", "Quoted", "02T05:00"), change("Quoted", "Lost", "03T05:00")],
    });
    expect(result.closed).toBe(true);
    expect(result.stage).toBe("closed");
    expect(states(result)).toBe("done upcoming upcoming upcoming upcoming");
    expect(result.steps.slice(1).every((step) => step.at === null)).toBe(true);
  });

  it("never dates a step that is still to come", () => {
    // Booked once, then moved back: the old booking time must not show on a step not reached.
    const result = tracker({
      status: "CONTACTED",
      activities: [change("Contacted", "Quoted", "02T05:00"), change("Quoted", "Contacted", "02T06:00")],
    });
    expect(result.steps[1]).toMatchObject({ state: "upcoming", at: null });
  });
});
