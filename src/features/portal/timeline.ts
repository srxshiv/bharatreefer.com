import { formatPlate } from "@/features/fleet/plate";
import { formatKg } from "@/lib/format";
import { CLIENT_STATUS_LABELS, parseStatusChange, type PortalStatus } from "./status";

// A request's story as its client reads it: when it was received, each change of status, price
// and dates, each truck allotted, setting off and delivering. Built from plain data, so it is
// the same on the server and in the tests.
//
// It is written from scratch for the client rather than copied from the desk's timeline. The
// desk's entries name team members and carry internal notes, emails sent and who brought the
// customer; here only the kinds listed below are read, each one is re-worded from its parts,
// and anything that does not have the expected shape is dropped rather than shown as it is.

export type TimelineKind =
  | "received"
  | "status"
  | "price"
  | "pickup"
  | "delivery"
  | "truck-allotted"
  | "on-the-road"
  | "delivered";

export type TimelineEvent = {
  at: Date;
  kind: TimelineKind;
  title: string;
  detail?: string;
  /** For a change of status, the status it changed to. */
  status?: PortalStatus;
};

/** An entry of the desk's timeline. Only `type`, `body` and `createdAt` are ever read. */
export type TimelineActivity = { type: string; body: string; createdAt: Date };

/** One truck's share of the request. */
export type TimelineTruck = {
  /** As stored ("HR55AR6518") or as printed; shown as printed. */
  plateNumber: string;
  loadKg: number;
  /** When the truck was allotted. */
  createdAt: Date;
  /** When its trip started, while the load is on board and on a trip. */
  tripStartedAt: Date | null;
  deliveredAt: Date | null;
};

export type TimelineInput = {
  createdAt: Date;
  /** Sent by the client from the portal, rather than through the website or the desk. */
  viaPortal: boolean;
  /** A dedicated booking: whole trucks, booked from the start. */
  dedicated: boolean;
  activities: readonly TimelineActivity[];
  trucks: readonly TimelineTruck[];
};

const AMOUNT = "₹[\\d,]+";
const DAY = "\\d{1,2} [A-Z][a-z]{2} \\d{4}";

function statusEvent(activity: TimelineActivity): TimelineEvent | null {
  const change = parseStatusChange(activity.body);
  if (!change || change.from === change.to) return null;
  const { from, to } = change;
  const forward: Record<PortalStatus, { title: string; detail: string }> = {
    NEW: { title: "Back to received", detail: "We are looking at your request again." },
    CONTACTED: { title: "In review", detail: "We are working on your quote." },
    QUOTED: { title: "Booked", detail: "Your load is booked. A truck follows." },
    COMPLETED: { title: "Delivered", detail: "Your load has been delivered." },
    LOST: { title: "Closed", detail: "This request was closed without a delivery." },
  };
  // A step back (a booking reopened, a delivery undone) says where it came from, so the
  // client is not left wondering why the tracker moved.
  const order: PortalStatus[] = ["NEW", "CONTACTED", "QUOTED", "COMPLETED"];
  const steppedBack = to !== "LOST" && (from === "LOST" || order.indexOf(to) < order.indexOf(from));
  return {
    at: activity.createdAt,
    kind: "status",
    status: to,
    title: forward[to].title,
    detail: steppedBack
      ? `Changed from ${CLIENT_STATUS_LABELS[from]} to ${CLIENT_STATUS_LABELS[to]}.`
      : forward[to].detail,
  };
}

function priceEvent(activity: TimelineActivity): TimelineEvent | null {
  const at = activity.createdAt;
  const set = new RegExp(`^Quote set to (${AMOUNT})$`).exec(activity.body);
  if (set) return { at, kind: "price", title: `Quote: ${set[1]}` };
  const changed = new RegExp(`^Quote changed from (${AMOUNT}) to (${AMOUNT})$`).exec(activity.body);
  if (changed) return { at, kind: "price", title: `Quote changed to ${changed[2]}`, detail: `It was ${changed[1]}.` };
  if (activity.body === "Quote removed") return { at, kind: "price", title: "Quote removed" };
  return null;
}

function dateEvent(activity: TimelineActivity, name: "Pickup" | "Delivery"): TimelineEvent | null {
  const at = activity.createdAt;
  const kind = name === "Pickup" ? "pickup" : "delivery";
  const set = new RegExp(`^${name} set for (${DAY})$`).exec(activity.body);
  if (set) return { at, kind, title: `${name} date set: ${set[1]}` };
  const moved = new RegExp(`^${name} moved from (${DAY}) to (${DAY})$`).exec(activity.body);
  if (moved) return { at, kind, title: `${name} date moved to ${moved[2]}`, detail: `It was ${moved[1]}.` };
  if (activity.body === `${name} date removed`) return { at, kind, title: `${name} date removed` };
  return null;
}

/**
 * How the desk's timeline entry for a trip starting begins. The portal reads only the truck
 * entries that start like this.
 */
export const ON_THE_ROAD_PREFIX = "On the road: ";

/** A registration plate as printed: capitals and digits in groups, nothing else. */
const PLATE = /^[A-Z0-9]{2,4}(?: [A-Z0-9]{1,4}){1,3}$/;

/**
 * The plate in the entry the desk writes when a trip starts: "On the road: 4,000 kg on
 * HR 55 AR 6518", or "On the road: HR 55 AR 6518 (whole truck)" for a dedicated booking. Null
 * for any other truck entry (placed, moved, taken off), which can name a team member.
 */
function plateOnTheRoad(body: string): string | null {
  if (!body.startsWith(ON_THE_ROAD_PREFIX)) return null;
  const match = /^(?:[\d,]+ kg on )?(.+?)(?: \(whole truck\))?$/.exec(body.slice(ON_THE_ROAD_PREFIX.length));
  if (!match) return null;
  const plate = formatPlate(match[1].replace(/\s+/g, "").toUpperCase());
  return PLATE.test(plate) ? plate : null;
}

function activityEvent(activity: TimelineActivity): TimelineEvent | null {
  switch (activity.type) {
    case "STATUS_CHANGE":
      return statusEvent(activity);
    case "PRICE_CHANGE":
      return priceEvent(activity);
    case "PICKUP_CHANGE":
      return dateEvent(activity, "Pickup");
    case "DELIVERY_CHANGE":
      return dateEvent(activity, "Delivery");
    case "ASSIGNMENT": {
      const plate = plateOnTheRoad(activity.body);
      return plate ? { at: activity.createdAt, kind: "on-the-road", title: `Truck ${plate} is on the road` } : null;
    }
    // Notes, emails sent, who brought the customer, which client it is filed under: the desk's own.
    default:
      return null;
  }
}

/** A trip start read from the truck matches one from the timeline when they are this close. */
const SAME_TRIP_MS = 60_000;

/**
 * When two things happened at the same moment (a delivery and the status it caused), the
 * conclusion reads first.
 */
const WEIGHT: Record<TimelineKind, number> = {
  status: 7,
  price: 6,
  pickup: 5,
  delivery: 4,
  delivered: 3,
  "on-the-road": 2,
  "truck-allotted": 1,
  received: 0,
};

/** Newest first; of two things at the same moment, the conclusion first. */
export function compareEvents(a: TimelineEvent, b: TimelineEvent): number {
  return b.at.getTime() - a.at.getTime() || WEIGHT[b.kind] - WEIGHT[a.kind];
}

/** Everything that happened to a request that its client may know, newest first. */
export function buildTimeline(input: TimelineInput): TimelineEvent[] {
  const events: TimelineEvent[] = [];

  events.push(
    input.dedicated
      ? {
          at: input.createdAt,
          kind: "received",
          title: "Booking confirmed",
          detail: "Dedicated trucks, booked for you by our desk.",
        }
      : {
          at: input.createdAt,
          kind: "received",
          title: input.viaPortal ? "Request sent from your portal" : "Request received",
        },
  );

  for (const activity of input.activities) {
    const event = activityEvent(activity);
    if (event) events.push(event);
  }

  for (const truck of input.trucks) {
    const plate = formatPlate(truck.plateNumber);
    const share = input.dedicated ? "The whole truck." : `${formatKg(truck.loadKg)} of your load.`;
    events.push({ at: truck.createdAt, kind: "truck-allotted", title: `Truck ${plate} allotted`, detail: share });

    // The desk writes a timeline entry when a trip starts, read above. A truck that is out
    // now adds its own start only if that entry is missing, so the trip is never listed twice.
    const started = truck.tripStartedAt;
    if (started) {
      const title = `Truck ${plate} is on the road`;
      const listed = events.some(
        (event) =>
          event.kind === "on-the-road" &&
          event.title === title &&
          Math.abs(event.at.getTime() - started.getTime()) <= SAME_TRIP_MS,
      );
      if (!listed) events.push({ at: started, kind: "on-the-road", title });
    }

    if (truck.deliveredAt) {
      events.push({
        at: truck.deliveredAt,
        kind: "delivered",
        title: `Delivered by truck ${plate}`,
        ...(input.dedicated ? {} : { detail: `${formatKg(truck.loadKg)} of your load.` }),
      });
    }
  }

  return events.sort(compareEvents);
}
