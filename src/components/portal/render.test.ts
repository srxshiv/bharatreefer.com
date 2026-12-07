import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_BANDS } from "@/config/materials";
import { DEFAULT_BUSINESS } from "@/config/site";
import { monthlyVolumes, statusCounts } from "@/features/portal/summary";
import { buildTimeline } from "@/features/portal/timeline";
import { buildTracker } from "@/features/portal/tracker";
import type { PortalShipment, PortalTruck } from "@/features/portal/types";
import { MonthlyChart, StatusChart } from "./charts";
import { FirstRequest } from "./first-request";
import { HelpCard } from "./help-card";
import { ProgressTracker } from "./progress-tracker";
import { RequestRow } from "./request-row";
import { ShipmentCard } from "./shipment-card";
import { TruckCard } from "./truck-card";
import { Timeline, UpdatesFeed } from "./updates";

// The portal's pieces rendered to HTML with made-up data: that each one renders at all in
// every state it has, says what it should, and never says what a client must not read. How
// they look is not checked here.

const at = (time: string) => new Date(`2026-12-${time}:00Z`);
const html = (element: ReactElement) => renderToStaticMarkup(element);
/** The text a reader gets, tags removed. */
const text = (element: ReactElement) => html(element).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const truck = (overrides: Partial<PortalTruck> = {}): PortalTruck => ({
  id: "a1",
  plateNumber: "HR55AR6518",
  capacityKg: 9000,
  loadKg: 4000,
  state: "on-the-road",
  allottedAt: at("03T06:00"),
  tripStartedAt: at("04T02:00"),
  deliveredAt: null,
  driverName: "Gurpreet Singh",
  driverPhone: "+919812345678",
  trackingUrl: "https://maps.app.goo.gl/abc",
  ...overrides,
});

function shipment(status: PortalShipment["status"], trucks: PortalTruck[] = [], dedicated = false): PortalShipment {
  const activities = [
    { type: "STATUS_CHANGE", body: "Status changed from Contacted to Quoted", createdAt: at("02T05:00") },
    ...(trucks.some((item) => item.tripStartedAt)
      ? [{ type: "ASSIGNMENT", body: "On the road: 4,000 kg on HR 55 AR 6518", createdAt: at("04T02:00") }]
      : []),
  ];
  const events = buildTimeline({
    createdAt: at("01T04:00"),
    viaPortal: true,
    dedicated,
    activities: status === "NEW" ? [] : activities,
    trucks: trucks.map((item) => ({ ...item, createdAt: item.allottedAt })),
  });
  const tracker = buildTracker({
    status,
    createdAt: at("01T04:00"),
    dedicated,
    trucks: trucks.map((item) => ({ createdAt: item.allottedAt, deliveredAt: item.deliveredAt, onTrip: item.state === "on-the-road" })),
    events,
  });
  return {
    id: "q1",
    reference: "BR-7K3Q9F",
    status,
    stage: tracker.stage,
    originCity: "Ludhiana",
    originState: "Punjab",
    destinationCity: "Mumbai",
    destinationState: "Maharashtra",
    material: "FROZEN",
    quantityKg: dedicated ? null : 4000,
    loadDescription: dedicated ? "32 ft, 14 pallets" : null,
    dedicated,
    pickupDate: "2026-12-09",
    deliveryDate: "2026-12-11",
    quotedAmount: dedicated ? null : 45_000,
    createdAt: at("01T04:00"),
    tracker,
    trucks,
  };
}

describe("ProgressTracker", () => {
  it("lists the five steps and marks the one the load is on", () => {
    const markup = html(createElement(ProgressTracker, { tracker: shipment("QUOTED", [truck()]).tracker }));
    for (const step of ["Received", "Booked", "Truck allotted", "On the road", "Delivered"]) expect(markup).toContain(step);
    expect(markup.match(/aria-current="step"/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="Progress: On the road"');
    // The time each step behind it was reached, in India time.
    expect(markup).toContain("1 Dec, 9:30 am");
    expect(markup).toContain("4 Dec, 7:30 am");
  });

  it("renders every stage, full and compact, without a hitch", () => {
    const cases = [
      shipment("NEW"),
      shipment("CONTACTED"),
      shipment("QUOTED"),
      shipment("QUOTED", [truck({ state: "allotted", tripStartedAt: null })]),
      shipment("QUOTED", [truck()]),
      shipment("QUOTED", [truck({ state: "delivered", deliveredAt: at("05T09:00"), tripStartedAt: null })]),
      shipment("COMPLETED", [truck({ state: "delivered", deliveredAt: at("05T09:00"), tripStartedAt: null })]),
      shipment("LOST"),
    ];
    for (const item of cases) {
      for (const compact of [false, true]) {
        expect(html(createElement(ProgressTracker, { tracker: item.tracker, compact })).length).toBeGreaterThan(50);
      }
    }
  });

  it("marks the last step of a delivered load as where it is", () => {
    const done = shipment("COMPLETED", [truck({ state: "delivered", deliveredAt: at("05T09:00"), tripStartedAt: null })]);
    const markup = html(createElement(ProgressTracker, { tracker: done.tracker }));
    expect(markup.match(/aria-current="step"/g)).toHaveLength(1);
    expect(markup).not.toContain("still to come");
  });

  it("says Closed plainly, with no steps, for a closed request", () => {
    const markup = text(createElement(ProgressTracker, { tracker: shipment("LOST").tracker }));
    expect(markup).toContain("Closed");
    expect(markup).not.toContain("Truck allotted");
    expect(markup).not.toContain("Delivered");
  });
});

describe("ShipmentCard and TruckCard", () => {
  it("shows the route, the load, the truck, its driver and a track button", () => {
    const markup = html(createElement(ShipmentCard, { shipment: shipment("QUOTED", [truck()]), bands: DEFAULT_BANDS }));
    for (const part of ["BR-7K3Q9F", "Ludhiana", "Mumbai", "Frozen", "4,000 kg", "HR 55 AR 6518", "Gurpreet Singh", "98123 45678", "Track live"]) {
      expect(markup).toContain(part);
    }
    expect(markup).toContain('href="https://maps.app.goo.gl/abc"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain('href="/client/requests/q1"');
  });

  it("has no track button without a working link, and no truck lines before a truck is allotted", () => {
    const noLink = html(createElement(ShipmentCard, { shipment: shipment("QUOTED", [truck({ trackingUrl: null })]), bands: DEFAULT_BANDS }));
    expect(noLink).not.toContain("Track live");
    const waiting = html(createElement(ShipmentCard, { shipment: shipment("QUOTED"), bands: DEFAULT_BANDS }));
    expect(waiting).not.toContain("HR 55");
    expect(waiting).toContain("View details");
  });

  it("names each button by its plate when several trucks are out", () => {
    const two = shipment("QUOTED", [truck(), truck({ id: "a2", plateNumber: "DL01LA4521", trackingUrl: "https://maps.app.goo.gl/def" })]);
    const markup = text(createElement(ShipmentCard, { shipment: two, bands: DEFAULT_BANDS }));
    expect(markup).toContain("Track HR 55 AR 6518");
    expect(markup).toContain("Track DL 01 LA 4521");
  });

  it("says Whole truck for a dedicated booking, never the truck's payload as a weight", () => {
    const dedicated = shipment("QUOTED", [truck({ loadKg: 9000 })], true);
    const card = text(createElement(ShipmentCard, { shipment: dedicated, bands: DEFAULT_BANDS }));
    expect(card).toContain("Whole truck");
    expect(card).toContain("Dedicated");
    expect(card).toContain("32 ft, 14 pallets");
    expect(card).not.toContain("9,000 kg");
    const detail = text(createElement(TruckCard, { truck: truck({ loadKg: 9000 }), dedicated: true }));
    expect(detail).toContain("Whole truck");
    expect(detail).toContain("9 t truck");
    expect(detail).not.toContain("9,000 kg");
  });

  it("shows a delivered truck without a driver or a link", () => {
    const delivered = truck({ state: "delivered", deliveredAt: at("05T09:00"), tripStartedAt: null, driverName: null, driverPhone: null, trackingUrl: null });
    const markup = text(createElement(TruckCard, { truck: delivered, dedicated: false }));
    expect(markup).toContain("Delivered");
    expect(markup).toContain("5 Dec, 2:30 pm");
    expect(markup).not.toContain("Track live");
    expect(markup).not.toContain("Driver");
  });
});

describe("charts", () => {
  const requests = [
    { createdAt: at("01T06:00"), material: "FROZEN" as const },
    { createdAt: at("05T06:00"), material: "FROZEN" as const },
    { createdAt: at("07T06:00"), material: "CHILLED" as const },
    { createdAt: new Date("2026-10-15T06:00:00Z"), material: "AMBIENT" as const },
  ];

  it("draws the months as a picture with a sentence, a legend and a table of the same numbers", () => {
    const markup = html(createElement(MonthlyChart, { months: monthlyVolumes(requests, "2026-12-08"), bands: DEFAULT_BANDS }));
    expect(markup).toContain('role="img"');
    expect(markup).toContain(
      'aria-label="4 requests from July 2026 to December 2026: Jul 0, Aug 0, Sep 0, Oct 1, Nov 0, Dec 3. By temperature: Frozen 2, Normal 1, Chilled 1."',
    );
    expect(markup).toContain("<table");
    expect(markup).toContain("December 2026");
    for (const band of ["Frozen", "Chilled", "Normal"]) expect(markup).toContain(band);
  });

  it("keeps its shape with nothing to chart, and with a single request", () => {
    const empty = html(createElement(MonthlyChart, { months: monthlyVolumes([], "2026-12-08"), bands: DEFAULT_BANDS }));
    expect(empty).toContain('aria-label="No requests from July 2026 to December 2026."');
    expect(empty).not.toContain("NaN");
    const one = html(createElement(MonthlyChart, { months: monthlyVolumes(requests.slice(0, 1), "2026-12-08"), bands: DEFAULT_BANDS }));
    expect(one).toContain("height:100%");
    expect(one).not.toContain("NaN");
  });

  it("splits the requests by status, each with its number and a link to its tab", () => {
    const counts = statusCounts([
      { status: "NEW", count: 1 },
      { status: "QUOTED", count: 2 },
      { status: "COMPLETED", count: 5 },
    ]);
    const markup = html(createElement(StatusChart, { counts }));
    expect(markup).toContain('aria-label="8 requests: Received 1, In review 0, Booked 2, Delivered 5, Closed 0."');
    expect(markup).toContain('href="/client/requests?status=booked"');
    expect(markup).toContain("63%");
    const empty = html(createElement(StatusChart, { counts: statusCounts([]) }));
    expect(empty).toContain('aria-label="No requests yet."');
    expect(empty).not.toContain("NaN");
  });
});

describe("lists", () => {
  it("renders a request row with its stage, its quote and a link to it", () => {
    const markup = text(createElement(RequestRow, { request: shipment("QUOTED", [truck()]), bands: DEFAULT_BANDS }));
    for (const part of ["BR-7K3Q9F", "Ludhiana", "to", "Mumbai", "On the road", "₹45,000", "Pickup 9 Dec 2026", "Delivery 11 Dec 2026"]) {
      expect(markup).toContain(part);
    }
  });

  it("renders the timeline and the feed, newest first", () => {
    const events = buildTimeline({
      createdAt: at("01T04:00"),
      viaPortal: true,
      dedicated: false,
      activities: [{ type: "PRICE_CHANGE", body: "Quote set to ₹45,000", createdAt: at("02T05:00") }],
      trucks: [],
    });
    const timeline = text(createElement(Timeline, { events }));
    expect(timeline.indexOf("Quote: ₹45,000")).toBeLessThan(timeline.indexOf("Request sent from your portal"));
    expect(timeline).toContain("2 Dec 2026, 10:30 am");

    const feed = html(
      createElement(UpdatesFeed, {
        events: events.map((event) => ({ ...event, requestId: "q1", reference: "BR-7K3Q9F", originCity: "Ludhiana", destinationCity: "Mumbai" })),
      }),
    );
    expect(feed).toContain('href="/client/requests/q1"');
    expect(feed).toContain("BR-7K3Q9F");
  });

  it("invites the first request, and always offers a person to call", () => {
    expect(html(createElement(FirstRequest, {}))).toContain('href="/client/new"');
    const help = html(createElement(HelpCard, { business: DEFAULT_BUSINESS, about: "request BR-7K3Q9F (Ludhiana to Mumbai)" }));
    expect(help).toContain(`href="tel:${DEFAULT_BUSINESS.phone}"`);
    expect(help).toContain("wa.me/");
    expect(help).toContain(encodeURIComponent("Hello, this is about request BR-7K3Q9F (Ludhiana to Mumbai)."));
  });
});
