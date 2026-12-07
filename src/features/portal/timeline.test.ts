import { describe, expect, it } from "vitest";
import { buildTimeline, type TimelineActivity, type TimelineInput, type TimelineTruck } from "./timeline";

const at = (time: string) => new Date(`2026-12-${time}:00Z`);

const base: TimelineInput = {
  createdAt: at("01T04:00"),
  viaPortal: false,
  dedicated: false,
  activities: [],
  trucks: [],
};

const activity = (type: string, body: string, time: string): TimelineActivity => ({ type, body, createdAt: at(time) });

const truck = (overrides: Partial<TimelineTruck> = {}): TimelineTruck => ({
  plateNumber: "HR55AR6518",
  loadKg: 4000,
  createdAt: at("03T06:00"),
  tripStartedAt: null,
  deliveredAt: null,
  ...overrides,
});

/** The timeline as "kind: title | detail" lines, for reading whole stories at a glance. */
const lines = (input: TimelineInput) =>
  buildTimeline(input).map((event) => `${event.kind}: ${event.title}${event.detail ? ` | ${event.detail}` : ""}`);

describe("buildTimeline: the request itself", () => {
  it("starts with the request being received", () => {
    expect(buildTimeline(base)).toEqual([{ at: at("01T04:00"), kind: "received", title: "Request received" }]);
  });

  it("says when the client sent it from the portal", () => {
    expect(lines({ ...base, viaPortal: true })).toEqual(["received: Request sent from your portal"]);
  });

  it("opens a dedicated booking as booked, without naming who entered it", () => {
    expect(lines({ ...base, dedicated: true })).toEqual([
      "received: Booking confirmed | Dedicated trucks, booked for you by our desk.",
    ]);
  });
});

describe("buildTimeline: status changes", () => {
  it("re-words each stage for the client and records where it went", () => {
    const events = buildTimeline({
      ...base,
      activities: [
        activity("STATUS_CHANGE", "Status changed from New to Contacted", "01T05:00"),
        activity("STATUS_CHANGE", "Status changed from Contacted to Quoted", "02T05:00"),
        activity("STATUS_CHANGE", "Status changed from Quoted to Completed", "05T05:00"),
      ],
    });
    expect(events.map((event) => [event.title, event.detail, event.status])).toEqual([
      ["Delivered", "Your load has been delivered.", "COMPLETED"],
      ["Booked", "Your load is booked. A truck follows.", "QUOTED"],
      ["In review", "We are working on your quote.", "CONTACTED"],
      ["Request received", undefined, undefined],
    ]);
  });

  it("never uses the desk's own stage names", () => {
    const text = JSON.stringify(
      buildTimeline({
        ...base,
        activities: [
          activity("STATUS_CHANGE", "Status changed from New to Contacted", "01T05:00"),
          activity("STATUS_CHANGE", "Status changed from Contacted to Quoted", "02T05:00"),
          activity("STATUS_CHANGE", "Status changed from Quoted to Lost", "03T05:00"),
          activity("STATUS_CHANGE", "Status changed from Lost to Contacted", "04T05:00"),
          activity("STATUS_CHANGE", "Status changed from Contacted to New", "04T06:00"),
        ],
      }),
    );
    for (const word of ["Contacted", "Quoted", "Lost", "Completed", "Spam", "New"]) expect(text).not.toContain(word);
  });

  it("says where a step back came from", () => {
    expect(
      lines({
        ...base,
        activities: [
          activity("STATUS_CHANGE", "Status changed from Quoted to Contacted", "03T05:00"),
          activity("STATUS_CHANGE", "Status changed from Lost to Quoted", "04T05:00"),
          activity("STATUS_CHANGE", "Status changed from Contacted to Lost", "05T05:00"),
        ],
      }).slice(0, 3),
    ).toEqual([
      "status: Closed | This request was closed without a delivery.",
      "status: Booked | Changed from Closed to Booked.",
      "status: In review | Changed from Booked to In review.",
    ]);
  });

  it("drops changes into and out of spam, and anything that does not parse", () => {
    expect(
      lines({
        ...base,
        activities: [
          activity("STATUS_CHANGE", "Status changed from New to Spam", "01T05:00"),
          activity("STATUS_CHANGE", "Status changed from Spam to New", "01T06:00"),
          activity("STATUS_CHANGE", "Priya moved it to Quoted", "01T07:00"),
          activity("STATUS_CHANGE", "Status changed from Quoted to Quoted", "01T08:00"),
        ],
      }),
    ).toEqual(["received: Request received"]);
  });
});

describe("buildTimeline: price and dates", () => {
  it("re-words the quote", () => {
    expect(
      lines({
        ...base,
        activities: [
          activity("PRICE_CHANGE", "Quote set to ₹45,000", "02T05:00"),
          activity("PRICE_CHANGE", "Quote changed from ₹45,000 to ₹1,48,500", "02T06:00"),
          activity("PRICE_CHANGE", "Quote removed", "02T07:00"),
        ],
      }).slice(0, 3),
    ).toEqual(["price: Quote removed", "price: Quote changed to ₹1,48,500 | It was ₹45,000.", "price: Quote: ₹45,000"]);
  });

  it("re-words the pickup and delivery dates", () => {
    expect(
      lines({
        ...base,
        activities: [
          activity("PICKUP_CHANGE", "Pickup set for 9 Dec 2026", "02T05:00"),
          activity("PICKUP_CHANGE", "Pickup moved from 9 Dec 2026 to 10 Dec 2026", "02T06:00"),
          activity("PICKUP_CHANGE", "Pickup date removed", "02T07:00"),
          activity("DELIVERY_CHANGE", "Delivery set for 12 Dec 2026", "02T08:00"),
          activity("DELIVERY_CHANGE", "Delivery moved from 12 Dec 2026 to 14 Dec 2026", "02T09:00"),
          activity("DELIVERY_CHANGE", "Delivery date removed", "02T10:00"),
        ],
      }).slice(0, 6),
    ).toEqual([
      "delivery: Delivery date removed",
      "delivery: Delivery date moved to 14 Dec 2026 | It was 12 Dec 2026.",
      "delivery: Delivery date set: 12 Dec 2026",
      "pickup: Pickup date removed",
      "pickup: Pickup date moved to 10 Dec 2026 | It was 9 Dec 2026.",
      "pickup: Pickup date set: 9 Dec 2026",
    ]);
  });

  it("drops a price or date entry with anything else written in it", () => {
    expect(
      lines({
        ...base,
        activities: [
          activity("PRICE_CHANGE", "Quote set to ₹45,000 (cost 38k, keep margin)", "02T05:00"),
          activity("PRICE_CHANGE", "Quote set to 45000", "02T05:30"),
          activity("PICKUP_CHANGE", "Pickup set for tomorrow", "02T06:00"),
          activity("DELIVERY_CHANGE", "Pickup set for 9 Dec 2026", "02T07:00"),
        ],
      }),
    ).toEqual(["received: Request received"]);
  });
});

describe("buildTimeline: what stays with the desk", () => {
  it("never shows notes, emails, placements, who brought it or which client it is under", () => {
    const hidden = [
      activity("NOTE", "Customer haggles. Do not go below 40k.", "02T05:00"),
      activity("NOTIFICATION", "Quote emailed to a@x.in, b@x.in", "02T05:01"),
      activity("REFERRER_CHANGE", "Credited to Priya Sharma (PRIYA)", "02T05:02"),
      activity("CLIENT_CHANGE", "Filed under client Verma Fresh Foods", "02T05:03"),
      activity("ASSIGNMENT", "Placed on HR 55 AR 6518 (whole truck), as Priya asked", "02T05:04"),
      activity("ASSIGNMENT", "Moved from HR 55 AR 6518 to DL 01 LA 4521", "02T05:05"),
      activity("ASSIGNMENT", "Took 4,000 kg off HR 55 AR 6518", "02T05:06"),
      activity("ASSIGNMENT", "4,000 kg delivered by HR 55 AR 6518", "02T05:07"),
      activity("SOMETHING_NEW", "Status changed from New to Contacted", "02T05:08"),
    ];
    const events = buildTimeline({ ...base, activities: hidden });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toMatch(/Priya|haggle|emailed|Verma|Placed|Moved/);
  });

  it("carries nothing of an entry beyond the reworded text", () => {
    const withAuthor = { ...activity("STATUS_CHANGE", "Status changed from New to Contacted", "01T05:00"), author: { name: "Priya Sharma" }, authorId: "u1" };
    const [event] = buildTimeline({ ...base, activities: [withAuthor] });
    expect(Object.keys(event).sort()).toEqual(["at", "detail", "kind", "status", "title"]);
  });
});

describe("buildTimeline: trucks", () => {
  it("lists a truck being allotted, with its share of the load", () => {
    expect(lines({ ...base, trucks: [truck()] })[0]).toBe("truck-allotted: Truck HR 55 AR 6518 allotted | 4,000 kg of your load.");
  });

  it("says a dedicated booking has the whole truck, never a weight", () => {
    const all = lines({ ...base, dedicated: true, trucks: [truck({ loadKg: 9000, deliveredAt: at("06T09:00") })] });
    expect(all).toEqual([
      "delivered: Delivered by truck HR 55 AR 6518",
      "truck-allotted: Truck HR 55 AR 6518 allotted | The whole truck.",
      "received: Booking confirmed | Dedicated trucks, booked for you by our desk.",
    ]);
    expect(all.join(" ")).not.toContain("9,000");
  });

  it("reads the trip start from the desk's entry, for a weighed load and a whole truck alike", () => {
    expect(
      lines({
        ...base,
        activities: [
          activity("ASSIGNMENT", "On the road: 4,000 kg on HR 55 AR 6518", "04T02:00"),
          activity("ASSIGNMENT", "On the road: DL 01 LA 4521 (whole truck)", "04T03:00"),
        ],
      }).slice(0, 2),
    ).toEqual(["on-the-road: Truck DL 01 LA 4521 is on the road", "on-the-road: Truck HR 55 AR 6518 is on the road"]);
  });

  it("drops a trip entry whose plate is not a plate", () => {
    expect(
      lines({
        ...base,
        activities: [
          activity("ASSIGNMENT", "On the road: with Priya driving", "04T02:00"),
          activity("ASSIGNMENT", "On the road: ", "04T03:00"),
        ],
      }),
    ).toEqual(["received: Request received"]);
  });

  it("lists a trip once when both the entry and the truck report it", () => {
    const events = buildTimeline({
      ...base,
      activities: [activity("ASSIGNMENT", "On the road: 4,000 kg on HR 55 AR 6518", "04T02:00")],
      trucks: [truck({ tripStartedAt: new Date(at("04T02:00").getTime() + 400) })],
    });
    expect(events.filter((event) => event.kind === "on-the-road")).toHaveLength(1);
  });

  it("falls back to the truck's own trip start when the entry is missing", () => {
    const events = buildTimeline({ ...base, trucks: [truck({ tripStartedAt: at("04T02:00") })] });
    expect(events[0]).toEqual({ at: at("04T02:00"), kind: "on-the-road", title: "Truck HR 55 AR 6518 is on the road" });
  });

  it("keeps a second trip of the same truck", () => {
    const events = buildTimeline({
      ...base,
      activities: [activity("ASSIGNMENT", "On the road: 2,000 kg on HR 55 AR 6518", "03T08:00")],
      trucks: [truck({ deliveredAt: at("03T20:00") }), truck({ createdAt: at("04T01:00"), tripStartedAt: at("04T02:00") })],
    });
    expect(events.filter((event) => event.kind === "on-the-road").map((event) => event.at)).toEqual([at("04T02:00"), at("03T08:00")]);
  });

  it("lists each delivery with the weight delivered", () => {
    expect(lines({ ...base, trucks: [truck({ deliveredAt: at("06T09:00") })] })[0]).toBe(
      "delivered: Delivered by truck HR 55 AR 6518 | 4,000 kg of your load.",
    );
  });
});

describe("buildTimeline: order", () => {
  it("is newest first", () => {
    const events = buildTimeline({
      ...base,
      activities: [
        activity("STATUS_CHANGE", "Status changed from New to Contacted", "01T05:00"),
        activity("PRICE_CHANGE", "Quote set to ₹45,000", "02T05:00"),
        activity("ASSIGNMENT", "On the road: 4,000 kg on HR 55 AR 6518", "04T02:00"),
      ],
      trucks: [truck({ deliveredAt: at("06T09:00") })],
    });
    const times = events.map((event) => event.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(events.map((event) => event.kind)).toEqual(["delivered", "on-the-road", "truck-allotted", "price", "status", "received"]);
  });

  it("puts the conclusion first when several things happen at once", () => {
    // Booking: the status, the price and the date are saved together. Ending a trip: the
    // delivery and the status it causes are written together.
    const events = buildTimeline({
      ...base,
      activities: [
        activity("PICKUP_CHANGE", "Pickup set for 9 Dec 2026", "02T05:00"),
        activity("PRICE_CHANGE", "Quote set to ₹45,000", "02T05:00"),
        activity("STATUS_CHANGE", "Status changed from Contacted to Quoted", "02T05:00"),
        activity("STATUS_CHANGE", "Status changed from Quoted to Completed", "06T09:00"),
      ],
      trucks: [truck({ deliveredAt: at("06T09:00") })],
    });
    expect(events.map((event) => event.title)).toEqual([
      "Delivered",
      "Delivered by truck HR 55 AR 6518",
      "Truck HR 55 AR 6518 allotted",
      "Booked",
      "Quote: ₹45,000",
      "Pickup date set: 9 Dec 2026",
      "Request received",
    ]);
  });

  it("does not change what it was given", () => {
    const activities = [
      activity("PRICE_CHANGE", "Quote set to ₹45,000", "02T05:00"),
      activity("STATUS_CHANGE", "Status changed from New to Contacted", "01T05:00"),
    ];
    const copy = structuredClone(activities);
    buildTimeline({ ...base, activities });
    expect(activities).toEqual(copy);
  });
});
