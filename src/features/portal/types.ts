import type { MaterialId } from "@/config/materials";
import type { PortalTab } from "./filters";
import type { PortalStatus, Stage } from "./status";
import type { MonthVolume, OverviewTotals, StatusCounts } from "./summary";
import type { TimelineEvent } from "./timeline";
import type { Tracker } from "./tracker";

// What the portal shows a client about their own requests. Plain data, so it can be cached,
// sent to the browser and built in tests. Nothing here carries the desk's side of a request:
// no internal notes, no team member, no promo code.

/** A truck carrying part or all of a request. */
export type PortalTruck = {
  /** The allotment's id. Only used to tell the trucks of a request apart. */
  id: string;
  /** As stored: "HR55AR6518". */
  plateNumber: string;
  capacityKg: number;
  /** The request's weight on this truck. For a dedicated booking, the truck's whole payload. */
  loadKg: number;
  state: "allotted" | "on-the-road" | "delivered";
  allottedAt: Date;
  /** When its trip started, while the load is on board and on a trip. */
  tripStartedAt: Date | null;
  deliveredAt: Date | null;
  /** The driver, only while the load is on board: afterwards the truck is someone else's. */
  driverName: string | null;
  /** E.164 */
  driverPhone: string | null;
  /** The truck's live location, only while the load is on board and the link still works. */
  trackingUrl: string | null;
};

/** A request as the lists show it. */
export type PortalRequest = {
  id: string;
  reference: string;
  status: PortalStatus;
  /** Finer than the status: whether a booked request has its truck, is on the road, and so on. */
  stage: Stage;
  originCity: string;
  originState: string;
  destinationCity: string;
  destinationState: string;
  material: MaterialId;
  /** Null for a dedicated booking, which has no weight. */
  quantityKg: number | null;
  loadDescription: string | null;
  dedicated: boolean;
  /** "YYYY-MM-DD" */
  pickupDate: string | null;
  /** "YYYY-MM-DD" */
  deliveryDate: string | null;
  /** Whole rupees. Null until we have quoted, and always for a dedicated booking. */
  quotedAmount: number | null;
  createdAt: Date;
};

/** A request with how far it has come and the trucks carrying it. */
export type PortalShipment = PortalRequest & {
  tracker: Tracker;
  /** Trucks it is on now or was delivered by, oldest first. */
  trucks: PortalTruck[];
};

/** Everything a client may see about one request. */
export type PortalRequestDetail = PortalShipment & {
  /** What was written on the request about the cargo. */
  notes: string | null;
  /** Sent from this portal, rather than through the website or by our desk. */
  viaPortal: boolean;
  /** Newest first. */
  timeline: TimelineEvent[];
};

/** Something that happened to one of the client's requests, for the overview's feed. */
export type FeedEvent = TimelineEvent & {
  requestId: string;
  reference: string;
  originCity: string;
  destinationCity: string;
};

export type PortalOverview = {
  /** "Good morning", by the clock in India when the page was read. */
  greeting: string;
  counts: StatusCounts;
  totals: OverviewTotals;
  /** Requests still under way, the ones furthest along first. At most `ACTIVE_SHOWN`. */
  active: PortalShipment[];
  /** Requests per month for the last six months, oldest first. */
  months: MonthVolume[];
  /** The latest things that happened across all requests, newest first. */
  feed: FeedEvent[];
};

export type PortalRequestList = {
  rows: PortalRequest[];
  /** Requests matching the search in the chosen tab. */
  total: number;
  pageCount: number;
  /** Requests matching the search, per tab. */
  counts: Record<PortalTab, number>;
};

/** The client's own account, as the Account page shows it. */
export type PortalAccount = {
  companyName: string;
  contactName: string;
  /** E.164 */
  phone: string;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  /** Every address that can sign in, the primary first. */
  emails: Array<{ email: string; isPrimary: boolean }>;
  /** The address this browser signed in with. */
  signedInAs: string;
};
