import { STAGE_NOTES, stageOf, type PortalStatus, type Stage } from "./status";
import type { TimelineEvent } from "./timeline";

// The progress tracker: the five steps every load goes through, how far this one has come and
// when it got there. Plain functions, shared by the server, the browser and the tests.

export const TRACKER_STEPS = ["received", "booked", "truck", "road", "delivered"] as const;

export type TrackerStepId = (typeof TRACKER_STEPS)[number];

export const TRACKER_LABELS: Record<TrackerStepId, string> = {
  received: "Received",
  booked: "Booked",
  truck: "Truck allotted",
  road: "On the road",
  delivered: "Delivered",
};

export type TrackerStep = {
  id: TrackerStepId;
  label: string;
  /** `done`: behind us. `current`: where the load is now. `upcoming`: still to come. */
  state: "done" | "current" | "upcoming";
  /** When the load got here, when that is known. Never set on a step still to come. */
  at: Date | null;
};

export type Tracker = {
  stage: Stage;
  steps: TrackerStep[];
  /** The request was closed without a delivery: the steps are not its story any more. */
  closed: boolean;
  /** The journey is over: the last step is where it is, and it is complete. */
  complete: boolean;
  /** What the stage means for the client, in one line. */
  note: string;
};

/** One truck's share of the request, as far as the tracker is concerned. */
export type TrackerTruck = {
  createdAt: Date;
  deliveredAt: Date | null;
  /** The truck is on its trip with this load on board. */
  onTrip: boolean;
};

export type TrackerInput = {
  status: PortalStatus;
  createdAt: Date;
  /** A dedicated booking is booked from the moment it is entered. */
  dedicated: boolean;
  trucks: readonly TrackerTruck[];
  /** The request's timeline (`buildTimeline`), for when it was booked, set off and was delivered. */
  events: readonly TimelineEvent[];
};

/** Which step each stage sits on. In review is still the first step: nothing is booked yet. */
const STEP_OF: Record<Exclude<Stage, "closed">, TrackerStepId> = {
  received: "received",
  review: "received",
  booked: "booked",
  truck: "truck",
  road: "road",
  part: "delivered",
  delivered: "delivered",
};

function earliest(dates: readonly Date[]): Date | null {
  return dates.length > 0 ? new Date(Math.min(...dates.map((date) => date.getTime()))) : null;
}

function latest(dates: readonly Date[]): Date | null {
  return dates.length > 0 ? new Date(Math.max(...dates.map((date) => date.getTime()))) : null;
}

/** When the request last changed to a status, from its timeline. */
function changedTo(events: readonly TimelineEvent[], status: PortalStatus): Date | null {
  return latest(events.filter((event) => event.kind === "status" && event.status === status).map((event) => event.at));
}

/** How far a request has come, step by step, with the time of each step that is known. */
export function buildTracker({ status, createdAt, dedicated, trucks, events }: TrackerInput): Tracker {
  const stage = stageOf(status, trucks);
  const closed = stage === "closed";
  const complete = stage === "delivered";

  const when: Record<TrackerStepId, Date | null> = {
    received: createdAt,
    booked: changedTo(events, "QUOTED") ?? (dedicated ? createdAt : null),
    truck: earliest(trucks.map((truck) => truck.createdAt)),
    road: earliest(events.filter((event) => event.kind === "on-the-road").map((event) => event.at)),
    // Only a finished journey has a delivery time; a part delivery shows on its truck.
    delivered: complete
      ? (changedTo(events, "COMPLETED") ?? latest(trucks.flatMap((truck) => (truck.deliveredAt ? [truck.deliveredAt] : []))))
      : null,
  };

  // A closed request keeps only its first step: how far it got before it was closed is in
  // its timeline, and the tracker says plainly that it is closed.
  const reached = closed ? 0 : TRACKER_STEPS.indexOf(STEP_OF[stage]);

  const steps = TRACKER_STEPS.map((id, index): TrackerStep => {
    const state = index < reached || (index === reached && (complete || closed)) ? "done" : index === reached ? "current" : "upcoming";
    return { id, label: TRACKER_LABELS[id], state, at: state === "upcoming" ? null : when[id] };
  });

  return { stage, steps, closed, complete, note: STAGE_NOTES[stage] };
}
