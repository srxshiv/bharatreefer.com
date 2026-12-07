import type { MaterialId } from "@/config/materials";

// Plain data shared by the server (./data) and the fleet board in the browser.

export type TruckStatus = "AVAILABLE" | "ON_TRIP" | "MAINTENANCE";

/**
 * Part or all of a quoted request, on board a truck. Staff see every load's weight and
 * temperature (and whether it has the whole truck), so they can tell how full a truck is, but
 * only their own requests' details: on anyone else's load `visible` is false and the request's
 * fields are left empty.
 */
export type FleetLoad = {
  assignmentId: string;
  visible: boolean;
  quoteId: string;
  reference: string;
  /** Weight on this truck. For a dedicated booking, the truck's whole payload. */
  loadKg: number;
  /** The whole request's weight, of which `loadKg` is on this truck. Null for a dedicated booking. */
  quantityKg: number | null;
  /** A dedicated booking: it has the whole truck, and no weight of its own. */
  dedicated: boolean;
  /** What a dedicated booking carries, in words. Null when nothing was written, or not visible. */
  loadDescription: string | null;
  material: MaterialId;
  originCity: string;
  destinationCity: string;
  /** ISO date, or null when the customer gave none. */
  pickupDate: string | null;
  /** ISO date, or null when the customer gave none. */
  deliveryDate: string | null;
  contactName: string;
  /** The customer's company: the request's own, or its client's. Null when unknown or not visible. */
  companyName: string | null;
  /** The customer's mobile, E.164, for sending them the tracking link. Empty when not visible. */
  phone: string;
  /** The address on the request itself. */
  email: string | null;
  /**
   * Everyone an email about this load goes to: every address of its client, and the request's
   * own. Empty when there is nobody to write to, or not visible.
   */
  emails: string[];
};

export type FleetTruck = {
  id: string;
  plateNumber: string;
  capacityKg: number;
  model: string | null;
  driverName: string | null;
  driverPhone: string | null;
  lengthFt: number | null;
  tyres: number | null;
  status: TruckStatus;
  /** ISO timestamp, while on a trip. */
  tripStartedAt: string | null;
  /** Live location link from the truck's GPS tracker. They last about two weeks. */
  trackingUrl: string | null;
  /** ISO timestamp of when `trackingUrl` was set. */
  trackingUrlSetAt: string | null;
  /** Weight on board. Can exceed the payload: the owner decides. A dedicated load counts as the whole payload. */
  usedKg: number;
  loads: FleetLoad[];
};

/**
 * A quoted request that can go on a truck: one with weight not yet placed, or a dedicated
 * booking, which has no weight and takes whole trucks instead.
 */
export type WaitingOrder = {
  id: string;
  reference: string;
  material: MaterialId;
  /** Null for a dedicated booking. */
  quantityKg: number | null;
  dedicated: boolean;
  /** What a dedicated booking carries, in words. */
  loadDescription: string | null;
  /** On trucks now or already delivered. Always 0 for a dedicated booking. */
  assignedKg: number;
  /** Asked for by staff and waiting for an admin to approve. Always 0 for a dedicated booking. */
  requestedKg: number;
  /** Trucks it is on now or was delivered by. A dedicated booking waits only while it has none. */
  truckCount: number;
  originCity: string;
  destinationCity: string;
  pickupDate: string | null;
  deliveryDate: string | null;
  contactName: string;
  /** The request's own company name, or its client's. */
  companyName: string | null;
  /** E.164 */
  phone: string;
  email: string | null;
};

export type LoadRequestStatus = "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED";

/** A staff member's ask to put (part of) a quoted request on a truck. */
export type FleetLoadRequest = {
  id: string;
  quoteId: string;
  reference: string;
  material: MaterialId;
  /** The weight asked for. For a dedicated booking, the truck's payload when it was asked. */
  loadKg: number;
  /** A dedicated booking: the ask is for the whole truck. */
  dedicated: boolean;
  truckId: string;
  plateNumber: string;
  /** Name of whoever asked, or null if their account is gone. */
  requestedBy: string | null;
  /** ISO timestamp. */
  createdAt: string;
  status: LoadRequestStatus;
  decidedBy: string | null;
};

export type FleetBoard = {
  /** Admins run the fleet. Staff see it, and ask for a truck for their own requests. */
  canManage: boolean;
  trucks: FleetTruck[];
  /**
   * Quoted requests still to place: every one for admins, their own for staff. A weighed
   * request waits while it has weight left to place; a dedicated booking while it has no truck.
   */
  waiting: WaitingOrder[];
  /**
   * Dedicated bookings that already have a truck. They have left the queue, but another truck
   * can still be added from the request itself ("Add another truck").
   */
  dedicatedPlaced: WaitingOrder[];
  /**
   * Asks waiting for an admin: everyone's for admins, their own for staff. Staff also see
   * their asks decided in the last week, so a declined one does not just disappear.
   */
  loadRequests: FleetLoadRequest[];
  quotedCount: number;
  /** India date when the board was read, "YYYY-MM-DD", for flagging close dates. */
  today: string;
};

export type FleetOutcome = { ok: true; message: string } | { ok: false; error: string };
