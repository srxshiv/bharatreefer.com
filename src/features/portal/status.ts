import { STATUS_LABELS, type QuoteStatusId } from "@/features/quotes/status";

// How a request's progress is worded for the client, in their portal. The desk works in its
// own stages (New, Contacted, Quoted, Completed, Lost, Spam); a client sees the same request
// as Received, In review, Booked, Delivered or Closed, and never sees one marked Spam. Plain
// functions, shared by the server, the browser and the tests.

/** The desk stages a client can see. Spam never reaches the portal. */
export const PORTAL_STATUSES = ["NEW", "CONTACTED", "QUOTED", "COMPLETED", "LOST"] as const;

export type PortalStatus = (typeof PORTAL_STATUSES)[number];

export const CLIENT_STATUS_LABELS: Record<PortalStatus, string> = {
  NEW: "Received",
  CONTACTED: "In review",
  QUOTED: "Booked",
  COMPLETED: "Delivered",
  LOST: "Closed",
};

/** Requests that are still under way: neither delivered nor closed. */
export const OPEN_STATUSES = ["NEW", "CONTACTED", "QUOTED"] as const satisfies readonly PortalStatus[];

export function isPortalStatus(value: unknown): value is PortalStatus {
  return typeof value === "string" && (PORTAL_STATUSES as readonly string[]).includes(value);
}

const DESK_LABELS = new Map<string, QuoteStatusId>(
  (Object.keys(STATUS_LABELS) as QuoteStatusId[]).map((status) => [STATUS_LABELS[status], status]),
);

/**
 * Reads a status change from a request's timeline, which the desk writes as "Status changed
 * from New to Contacted" with its own stage names. Null when the text is anything else, and
 * when either side is Spam: that a request was once set aside as spam is not the client's
 * business.
 */
export function parseStatusChange(body: string): { from: PortalStatus; to: PortalStatus } | null {
  const match = /^Status changed from (.+) to (.+)$/.exec(body);
  if (!match) return null;
  const from = DESK_LABELS.get(match[1]);
  const to = DESK_LABELS.get(match[2]);
  if (!from || !to || !isPortalStatus(from) || !isPortalStatus(to)) return null;
  return { from, to };
}

/**
 * Where a request is on its way, finer than its status: a booked request is waiting for a
 * truck, has one, is on the road, or is partly delivered.
 */
export const STAGES = ["received", "review", "booked", "truck", "road", "part", "delivered", "closed"] as const;

export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  received: "Received",
  review: "In review",
  booked: "Booked",
  truck: "Truck allotted",
  road: "On the road",
  part: "Part delivered",
  delivered: "Delivered",
  closed: "Closed",
};

/** What the stage means for the client, in one line. */
export const STAGE_NOTES: Record<Stage, string> = {
  received: "We have your request and will come back to you with a quote.",
  review: "We are working on your quote.",
  booked: "Your load is booked. We will tell you as soon as its truck is allotted.",
  truck: "Your truck is allotted. You will hear from us when it sets off.",
  road: "Your load is on the road.",
  part: "Part of your load has been delivered. The rest follows.",
  delivered: "Your load has been delivered.",
  closed: "This request was closed without a delivery. Call us if that is not what you expected.",
};

/** One truck's share of a request, as far as the stage is concerned. */
export type StageLoad = {
  deliveredAt: Date | string | null;
  /** The truck is on its trip with this load on board. */
  onTrip: boolean;
};

/**
 * The stage of a request, from its status and the trucks it is on. Only a booked request has
 * trucks to look at: once any of them has delivered it is partly delivered until the desk
 * marks the whole request delivered; before that it is as far along as its furthest truck.
 */
export function stageOf(status: PortalStatus, loads: readonly StageLoad[]): Stage {
  switch (status) {
    case "NEW":
      return "received";
    case "CONTACTED":
      return "review";
    case "COMPLETED":
      return "delivered";
    case "LOST":
      return "closed";
    case "QUOTED": {
      if (loads.some((load) => load.deliveredAt !== null)) return "part";
      if (loads.some((load) => load.onTrip)) return "road";
      return loads.length > 0 ? "truck" : "booked";
    }
  }
}

/** How far along each stage is, for putting the shipments nearest to delivery first. */
const PROGRESS: Record<Stage, number> = {
  road: 6,
  part: 5,
  truck: 4,
  booked: 3,
  review: 2,
  received: 1,
  delivered: 0,
  closed: 0,
};

/** Sorts requests so the ones furthest along come first; equal ones keep their order. */
export function byProgress<T extends { stage: Stage }>(requests: readonly T[]): T[] {
  return requests
    .map((request, index) => ({ request, index }))
    .sort((a, b) => PROGRESS[b.request.stage] - PROGRESS[a.request.stage] || a.index - b.index)
    .map(({ request }) => request);
}
