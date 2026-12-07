import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { CLIENT_LOGIN_PATH } from "@/features/clients/cookie";
import { CLIENT_DATA_TAG, CLIENT_PAGE_CACHE, requireClient } from "@/features/clients/session";
import { quoteAssignmentSelect, toQuoteAssignment } from "@/features/fleet/data";
import { countPortalRequestsFrom, createQuoteRequest } from "@/features/quotes/data";
import type { QuoteRequestInput } from "@/features/quotes/schema";
import { dateInIndia, startOfDayInIndia, toIsoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { recipientList } from "@/lib/email";
import type { TruckPlan } from "@/lib/truck-plan";
import { PORTAL_PAGE_SIZE, PORTAL_TABS, type PortalFilters, type PortalTab, pageCount } from "./filters";
import { OPEN_STATUSES, byProgress, isPortalStatus, stageOf, type PortalStatus, type Stage } from "./status";
import { chartStart, greeting, monthlyVolumes, overviewTotals, statusCounts } from "./summary";
import {
  ON_THE_ROAD_PREFIX,
  buildTimeline,
  compareEvents,
  type TimelineActivity,
  type TimelineEvent,
  type TimelineTruck,
} from "./timeline";
import { buildTracker } from "./tracker";
import type {
  FeedEvent,
  PortalAccount,
  PortalOverview,
  PortalRequest,
  PortalRequestDetail,
  PortalRequestList,
  PortalShipment,
  PortalTruck,
} from "./types";

// Everything the client portal reads and writes about requests. This file is the portal's
// security boundary, and it keeps three rules:
//
// 1. Every function finds out who is asking itself, with `requireClient()`. Nothing takes a
//    client's id as an argument, so nothing here can be asked about somebody else.
// 2. Every query carries that client's id in its own WHERE clause (`own()` below). A row is
//    never fetched first and compared afterwards, so a request that is not theirs is simply
//    not found, exactly like one that does not exist.
// 3. Only the columns a client may see are selected. The desk's side of a request never leaves
//    the database on this path: internal notes, emails sent, who entered or brought it, promo
//    codes, asks for a truck, the visitor's IP hash, and the team's notes about the client.
//
// Reads are cached privately (kept by the client's own browser with the pages that used them,
// never on the server) under `CLIENT_DATA_TAG`, like the desk's.

/** Open requests read for the overview. A client with more sees the rest under Requests. */
const OPEN_LIMIT = 60;
/** How many of them the overview shows as cards. */
export const ACTIVE_SHOWN = 6;
/** How many entries the overview's feed shows, and how many of each kind are read to fill it. */
export const FEED_SHOWN = 10;
const FEED_READ = 12;
/** Requests one client may send from the portal inside the window. */
export const PORTAL_REQUEST_LIMIT = 20;
const PORTAL_REQUEST_WINDOW_MS = 60 * 60 * 1000;
/** The same request sent again within this long is a double submission, not a second load. */
const DOUBLE_SUBMIT_MS = 15_000;

/**
 * The client's own requests: filed under them, and never one the desk set aside as spam. Every
 * query below starts from this; anything else it asks for is added to it, never in its place.
 */
function own(clientId: string, ...also: Prisma.QuoteRequestWhereInput[]) {
  return {
    clientId,
    status: { not: "SPAM" },
    ...(also.length > 0 ? { AND: also } : {}),
  } satisfies Prisma.QuoteRequestWhereInput;
}

/** What a client may see of a request in a list. */
const requestSelect = {
  id: true,
  reference: true,
  status: true,
  originCity: true,
  originState: true,
  destinationCity: true,
  destinationState: true,
  material: true,
  quantityKg: true,
  loadDescription: true,
  dedicated: true,
  pickupDate: true,
  deliveryDate: true,
  quotedAmount: true,
  viaPortal: true,
  createdAt: true,
} satisfies Prisma.QuoteRequestSelect;

/** The same, with what was written about the cargo, for the request's own page. */
const detailSelect = { ...requestSelect, notes: true } satisfies Prisma.QuoteRequestSelect;

type RequestRow = Prisma.QuoteRequestGetPayload<{ select: typeof requestSelect }>;

/** A truck's share of a request, with which request it is. */
const truckSelect = { ...quoteAssignmentSelect, quoteRequestId: true } satisfies Prisma.TruckAssignmentSelect;

type TruckRow = Prisma.TruckAssignmentGetPayload<{ select: typeof truckSelect }>;

/** Just enough of a truck's share to tell a booked request's stage. */
const stageSelect = {
  quoteRequestId: true,
  deliveredAt: true,
  vehicle: { select: { status: true } },
} satisfies Prisma.TruckAssignmentSelect;

/**
 * The timeline entries a client may see: changes of status, price and dates, and a trip
 * starting. Notes, emails sent, placements (which name team members), who brought the customer
 * and which client it is filed under are never read. The author is never selected.
 */
const CLIENT_ACTIVITIES = {
  OR: [
    { type: { in: ["STATUS_CHANGE", "PRICE_CHANGE", "PICKUP_CHANGE", "DELIVERY_CHANGE"] } },
    { type: "ASSIGNMENT", body: { startsWith: ON_THE_ROAD_PREFIX } },
  ],
} satisfies Prisma.QuoteActivityWhereInput;

const activitySelect = {
  quoteRequestId: true,
  type: true,
  body: true,
  createdAt: true,
} satisfies Prisma.QuoteActivitySelect;

/** What the feed says about the request an entry belongs to. */
const feedRequestSelect = {
  id: true,
  reference: true,
  originCity: true,
  destinationCity: true,
  dedicated: true,
  viaPortal: true,
  createdAt: true,
} satisfies Prisma.QuoteRequestSelect;

type FeedRequest = Prisma.QuoteRequestGetPayload<{ select: typeof feedRequestSelect }>;

/** Ids are cuids. Anything else from the address bar is not worth a query. */
function isRequestId(id: unknown): id is string {
  return typeof id === "string" && /^[a-z0-9]{1,64}$/i.test(id);
}

/** Live location links are saved as web addresses; anything else is never made a link. */
function webLink(url: string | null): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

function toPortalTruck(row: TruckRow, now: number): PortalTruck {
  const truck = toQuoteAssignment(row, now);
  const onBoard = truck.deliveredAt === null;
  return {
    id: truck.id,
    plateNumber: truck.plateNumber,
    capacityKg: truck.capacityKg,
    loadKg: truck.loadKg,
    state: !onBoard ? "delivered" : truck.status === "ON_TRIP" ? "on-the-road" : "allotted",
    allottedAt: truck.createdAt,
    tripStartedAt: truck.tripStartedAt,
    deliveredAt: truck.deliveredAt,
    // Once a load is delivered its truck moves on to other customers, and its driver may
    // change: the driver's name and number are the client's only while it carries their load.
    driverName: onBoard ? truck.driverName : null,
    driverPhone: onBoard ? truck.driverPhone : null,
    trackingUrl: webLink(truck.trackingUrl),
  };
}

/** A stored request as the lists show it. `status` is the row's own, already known to be a client's to see. */
function toPortalRequest(row: RequestRow, status: PortalStatus, stage: Stage): PortalRequest {
  return {
    id: row.id,
    reference: row.reference,
    status,
    stage,
    originCity: row.originCity,
    originState: row.originState,
    destinationCity: row.destinationCity,
    destinationState: row.destinationState,
    material: row.material,
    quantityKg: row.quantityKg,
    loadDescription: row.loadDescription,
    dedicated: row.dedicated,
    pickupDate: row.pickupDate ? toIsoDate(row.pickupDate) : null,
    deliveryDate: row.deliveryDate ? toIsoDate(row.deliveryDate) : null,
    quotedAmount: row.quotedAmount,
    createdAt: row.createdAt,
  };
}

function timelineTruck(truck: PortalTruck): TimelineTruck {
  return {
    plateNumber: truck.plateNumber,
    loadKg: truck.loadKg,
    createdAt: truck.allottedAt,
    tripStartedAt: truck.tripStartedAt,
    deliveredAt: truck.deliveredAt,
  };
}

/**
 * A stored request as the portal shows it, with how far it has come. Null for a row that is
 * not a client's to see: the queries already leave spam out, and this makes sure of it.
 */
function toShipment(
  row: RequestRow,
  trucks: PortalTruck[],
  activities: readonly TimelineActivity[],
): { shipment: PortalShipment; timeline: TimelineEvent[] } | null {
  if (!isPortalStatus(row.status)) return null;
  const timeline = buildTimeline({
    createdAt: row.createdAt,
    viaPortal: row.viaPortal,
    dedicated: row.dedicated,
    activities,
    trucks: trucks.map(timelineTruck),
  });
  const tracker = buildTracker({
    status: row.status,
    createdAt: row.createdAt,
    dedicated: row.dedicated,
    trucks: trucks.map((truck) => ({
      createdAt: truck.allottedAt,
      deliveredAt: truck.deliveredAt,
      onTrip: truck.state === "on-the-road",
    })),
    events: timeline,
  });
  return { shipment: { ...toPortalRequest(row, row.status, tracker.stage), tracker, trucks }, timeline };
}

function groupedBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

/**
 * The overview: how many requests are where, the ones under way with their trucks, the last
 * six months in numbers and the latest news across all of them. One round trip.
 */
export async function getPortalOverview(): Promise<PortalOverview> {
  "use cache: private";
  cacheLife(CLIENT_PAGE_CACHE);
  cacheTag(CLIENT_DATA_TAG);
  // Who is asking decides whose requests are read, so the session check comes first.
  const client = await requireClient();
  const mine = own(client.id);
  const booked = own(client.id, { status: "QUOTED" });
  const now = new Date();
  const today = dateInIndia();

  const [groups, open, bookedTrucks, bookedActivities, charted, feedActivities, feedDelivered, feedRequests] =
    await Promise.all([
      db().quoteRequest.groupBy({ by: ["status"], where: mine, _count: { _all: true } }),
      db().quoteRequest.findMany({
        where: own(client.id, { status: { in: [...OPEN_STATUSES] } }),
        orderBy: { createdAt: "desc" },
        take: OPEN_LIMIT,
        select: requestSelect,
      }),
      // Only a booked request is on trucks, and only its timeline has anything the tracker dates.
      db().truckAssignment.findMany({
        where: { quoteRequest: booked },
        orderBy: { createdAt: "asc" },
        take: 500,
        select: truckSelect,
      }),
      db().quoteActivity.findMany({
        where: { quoteRequest: booked, ...CLIENT_ACTIVITIES },
        orderBy: { createdAt: "desc" },
        take: 500,
        select: activitySelect,
      }),
      db().quoteRequest.findMany({
        where: own(client.id, { createdAt: { gte: startOfDayInIndia(chartStart(today)) } }),
        take: 5000,
        select: { createdAt: true, material: true },
      }),
      db().quoteActivity.findMany({
        where: { quoteRequest: mine, ...CLIENT_ACTIVITIES },
        orderBy: { createdAt: "desc" },
        take: FEED_READ,
        select: { ...activitySelect, quoteRequest: { select: feedRequestSelect } },
      }),
      db().truckAssignment.findMany({
        where: { quoteRequest: mine, deliveredAt: { not: null } },
        orderBy: { deliveredAt: "desc" },
        take: FEED_READ,
        select: { ...truckSelect, quoteRequest: { select: feedRequestSelect } },
      }),
      db().quoteRequest.findMany({
        where: mine,
        orderBy: { createdAt: "desc" },
        take: FEED_READ,
        select: feedRequestSelect,
      }),
    ]);

  const counts = statusCounts(groups.map((group) => ({ status: group.status, count: group._count._all })));

  const trucksOf = groupedBy(bookedTrucks, (row) => row.quoteRequestId);
  const activitiesOf = groupedBy(bookedActivities, (row) => row.quoteRequestId);
  const shipments = open.flatMap((row) => {
    const trucks = (trucksOf.get(row.id) ?? []).map((truck) => toPortalTruck(truck, now.getTime()));
    const built = toShipment(row, trucks, activitiesOf.get(row.id) ?? []);
    return built ? [built.shipment] : [];
  });

  // The feed: each request that has news gets its own short timeline, and the newest entries
  // of them all are shown. A request is only in it with what was read about it above.
  type Bucket = { request: FeedRequest; activities: TimelineActivity[]; trucks: Map<string, TimelineTruck> };
  const buckets = new Map<string, Bucket>();
  const bucket = (request: FeedRequest): Bucket => {
    let found = buckets.get(request.id);
    if (!found) {
      found = { request, activities: [], trucks: new Map() };
      buckets.set(request.id, found);
    }
    return found;
  };
  for (const request of feedRequests) bucket(request);
  for (const row of open) bucket(row);
  for (const { quoteRequest, ...activity } of feedActivities) bucket(quoteRequest).activities.push(activity);
  for (const { quoteRequest, ...row } of feedDelivered) {
    bucket(quoteRequest).trucks.set(row.id, timelineTruck(toPortalTruck(row, now.getTime())));
  }
  for (const row of bookedTrucks) {
    buckets.get(row.quoteRequestId)?.trucks.set(row.id, timelineTruck(toPortalTruck(row, now.getTime())));
  }
  const feed: FeedEvent[] = [...buckets.values()]
    .flatMap(({ request, activities, trucks }) =>
      buildTimeline({
        createdAt: request.createdAt,
        viaPortal: request.viaPortal,
        dedicated: request.dedicated,
        activities,
        trucks: [...trucks.values()],
      }).map((event) => ({
        ...event,
        requestId: request.id,
        reference: request.reference,
        originCity: request.originCity,
        destinationCity: request.destinationCity,
      })),
    )
    .sort(compareEvents)
    .slice(0, FEED_SHOWN);

  return {
    greeting: greeting(now),
    counts,
    totals: overviewTotals(counts),
    active: byProgress(shipments).slice(0, ACTIVE_SHOWN),
    months: monthlyVolumes(charted, today),
    feed,
  };
}

/** Part of a reference, or of the loading or unloading city. Empty text narrows nothing. */
function searching(q: string): Prisma.QuoteRequestWhereInput[] {
  if (!q) return [];
  const contains = { contains: q, mode: "insensitive" } as const;
  return [{ OR: [{ reference: contains }, { originCity: contains }, { destinationCity: contains }] }];
}

/** The client's requests, newest first, a page at a time, with how many each status tab holds. */
export async function listPortalRequests(filters: PortalFilters): Promise<PortalRequestList> {
  "use cache: private";
  cacheLife(CLIENT_PAGE_CACHE);
  cacheTag(CLIENT_DATA_TAG);
  const client = await requireClient();
  // Read again here rather than trusted: the page parses the address, but this is the boundary.
  const tab: PortalTab = PORTAL_TABS.includes(filters.status) ? filters.status : "ALL";
  const q = typeof filters.q === "string" ? filters.q.trim().slice(0, 100) : "";
  const page = Number.isInteger(filters.page) && filters.page >= 1 ? filters.page : 1;

  const found = own(client.id, ...searching(q));
  const [rows, groups, bookedTrucks] = await Promise.all([
    db().quoteRequest.findMany({
      where: tab === "ALL" ? found : own(client.id, ...searching(q), { status: tab }),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PORTAL_PAGE_SIZE,
      take: PORTAL_PAGE_SIZE,
      select: requestSelect,
    }),
    db().quoteRequest.groupBy({ by: ["status"], where: found, _count: { _all: true } }),
    // For telling "truck allotted" and "on the road" apart from plain "booked" in the rows.
    db().truckAssignment.findMany({
      where: { quoteRequest: own(client.id, { status: "QUOTED" }) },
      take: 2000,
      select: stageSelect,
    }),
  ]);

  const byStatus = statusCounts(groups.map((group) => ({ status: group.status, count: group._count._all })));
  const counts: Record<PortalTab, number> = {
    ALL: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
    ...byStatus,
  };
  const trucksOf = groupedBy(bookedTrucks, (row) => row.quoteRequestId);

  return {
    rows: rows.flatMap((row): PortalRequest[] => {
      if (!isPortalStatus(row.status)) return [];
      const loads = (trucksOf.get(row.id) ?? []).map((truck) => ({
        deliveredAt: truck.deliveredAt,
        onTrip: truck.deliveredAt === null && truck.vehicle.status === "ON_TRIP",
      }));
      return [toPortalRequest(row, row.status, stageOf(row.status, loads))];
    }),
    total: counts[tab],
    pageCount: pageCount(counts[tab]),
    counts,
  };
}

/**
 * One request with its trucks and its story. Null when it is not this client's (or was set
 * aside as spam, or does not exist): the three cases are told apart nowhere, so the page that
 * answers "not found" gives nothing away.
 */
export async function getPortalRequest(id: string): Promise<PortalRequestDetail | null> {
  "use cache: private";
  cacheLife(CLIENT_PAGE_CACHE);
  cacheTag(CLIENT_DATA_TAG);
  const client = await requireClient();
  if (!isRequestId(id)) return null;
  const mine = own(client.id);
  const now = Date.now();

  // The request, its trucks and its timeline run together, and each is scoped to the client
  // on its own: none of them relies on another having checked.
  const [request, trucks, activities] = await Promise.all([
    db().quoteRequest.findFirst({ where: own(client.id, { id }), select: detailSelect }),
    db().truckAssignment.findMany({
      where: { quoteRequestId: id, quoteRequest: mine },
      orderBy: { createdAt: "asc" },
      select: truckSelect,
    }),
    db().quoteActivity.findMany({
      where: { quoteRequestId: id, quoteRequest: mine, ...CLIENT_ACTIVITIES },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: activitySelect,
    }),
  ]);
  if (!request) return null;

  const built = toShipment(
    request,
    trucks.map((truck) => toPortalTruck(truck, now)),
    activities,
  );
  if (!built) return null;
  return { ...built.shipment, notes: request.notes, viaPortal: request.viaPortal, timeline: built.timeline };
}

/**
 * The signed-in client's own account: the company's details and the addresses that can sign
 * in. The team's notes about the client are not selected.
 */
export async function getPortalAccount(): Promise<PortalAccount> {
  "use cache: private";
  cacheLife(CLIENT_PAGE_CACHE);
  cacheTag(CLIENT_DATA_TAG);
  const client = await requireClient();
  const [account, emails] = await Promise.all([
    db().client.findUnique({
      where: { id: client.id },
      select: { companyName: true, contactName: true, phone: true, gstin: true, address: true, city: true, state: true },
    }),
    db().clientEmail.findMany({
      where: { clientId: client.id },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { email: true, isPrimary: true },
    }),
  ]);
  // The account went away between the session check and this read: signed out, in effect.
  if (!account) redirect(CLIENT_LOGIN_PATH);
  return { ...account, emails, signedInAs: client.email };
}

export type PortalSubmission =
  /** Stored. `emails` is everyone its confirmation goes to. */
  | { outcome: "created"; id: string; reference: string; emails: string[] }
  /** The same request arrived twice within moments: the first one stands, nothing new is stored. */
  | { outcome: "already-sent"; id: string; reference: string; emails: string[] }
  /** Too many requests from this client within the hour. */
  | { outcome: "too-many" };

/** A calendar day as the database stores it: midnight UTC. */
function storedDate(isoDate: string | undefined): Date | null {
  return isoDate ? new Date(`${isoDate}T00:00:00Z`) : null;
}

/**
 * Stores a request the signed-in client sent from the portal: filed under them, marked as
 * sent from the portal. `input` and `plan` are already validated by the caller. At most
 * `PORTAL_REQUEST_LIMIT` an hour per client, and the same request sent twice within moments
 * (a double click, a retry on a bad connection) is stored once.
 */
export async function createPortalRequest(
  input: QuoteRequestInput,
  plan: TruckPlan,
  meta: { ipHash: string | null; userAgent: string | null },
): Promise<PortalSubmission> {
  const client = await requireClient();
  const now = Date.now();
  // Every address on the account gets the confirmation, and the one typed on the form too.
  const emails = recipientList([...client.emails, input.email]);

  const [recent, twin] = await Promise.all([
    countPortalRequestsFrom(client.id, new Date(now - PORTAL_REQUEST_WINDOW_MS)),
    db().quoteRequest.findFirst({
      where: {
        clientId: client.id,
        viaPortal: true,
        createdAt: { gte: new Date(now - DOUBLE_SUBMIT_MS) },
        originState: input.originState,
        originCity: input.originCity,
        destinationState: input.destinationState,
        destinationCity: input.destinationCity,
        material: input.material,
        quantityKg: input.quantityKg,
        pickupDate: storedDate(input.pickupDate),
        deliveryDate: storedDate(input.deliveryDate),
        notes: input.notes ?? null,
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, reference: true },
    }),
  ]);
  if (twin) return { outcome: "already-sent", ...twin, emails };
  if (recent >= PORTAL_REQUEST_LIMIT) return { outcome: "too-many" };

  const created = await createQuoteRequest(input, plan, {
    ipHash: meta.ipHash,
    userAgent: meta.userAgent,
    clientId: client.id,
    viaPortal: true,
  });
  return { outcome: "created", ...created, emails };
}
