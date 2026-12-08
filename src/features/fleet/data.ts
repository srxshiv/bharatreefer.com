import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import type { MaterialId } from "@/config/materials";
import { ADMIN_DATA_TAG, ADMIN_PAGE_CACHE, requireAdmin, requireUser, type User } from "@/features/auth/session";
import { quoteRecipients } from "@/features/clients/recipients";
import { getSiteContent } from "@/features/content/data";
import { visibleTo } from "@/features/quotes/visibility";
import { dateInIndia, toIsoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { recipientList, sendEmail } from "@/lib/email";
import { formatKg } from "@/lib/format";
import { isWaiting } from "./board-state";
import { earliestDate } from "./dates";
import { trackingLinkEmail } from "./emails";
import { formatPlate } from "./plate";
import { isTrackingLinkFresh } from "./tracking";
import type {
  FleetBoard,
  FleetLoad,
  FleetLoadRequest,
  FleetOutcome,
  FleetTruck,
  LoadRequestStatus,
  TruckStatus,
  WaitingOrder,
} from "./types";
import type { VehicleInput } from "./vehicle-input";

export type { FleetBoard, FleetLoad, FleetLoadRequest, FleetOutcome, FleetTruck, WaitingOrder };

// Every function here checks the session itself, like src/features/quotes/admin.ts.
//
// Who does what:
// - Everyone signed in sees every truck and how full it is. Staff see the details of their own
//   requests' loads only (src/features/quotes/visibility.ts); the rest arrive as weight and
//   temperature alone.
// - Only admins change the fleet: trucks, trips, and placing, moving or removing loads.
// - Staff ask for a truck for their own quoted requests. An admin approves the ask, which
//   places the load with the same checks as placing it directly, or declines it.
//
// The rules:
// - A load is on board while its assignment has no delivery time. Ending a trip delivers
//   everything on the truck; a request whose weight has all been delivered is marked Completed.
// - The owner decides what goes where. Any load can go on any truck: trucks have no
//   temperature of their own, and loads of different temperatures can share one. Trucks can be
//   loaded past their payload (the board shows by how much). Only trucks on a trip or in
//   maintenance take no new loads.
// - A request never has more weight placed than it weighs.
// - A dedicated booking has no weight. It takes whole trucks: on each one its load is that
//   truck's payload, read from the truck here and never taken from the browser. It can have
//   several trucks, each of them once. It waits for a truck while it has none at all, and is
//   Completed when a trip ends and none of its trucks is still out.

const vehicleSelect = {
  id: true,
  plateNumber: true,
  capacityKg: true,
  model: true,
  driverName: true,
  driverPhone: true,
  lengthFt: true,
  tyres: true,
  status: true,
  tripStartedAt: true,
  trackingUrl: true,
  trackingUrlSetAt: true,
} satisfies Prisma.VehicleSelect;

const orderSelect = {
  id: true,
  reference: true,
  material: true,
  quantityKg: true,
  dedicated: true,
  loadDescription: true,
  originCity: true,
  destinationCity: true,
  pickupDate: true,
  deliveryDate: true,
  contactName: true,
  companyName: true,
  phone: true,
  email: true,
  clientId: true,
  createdAt: true,
} satisfies Prisma.QuoteRequestSelect;

const ON_BOARD = { deliveredAt: null, quoteRequest: { status: "QUOTED" } } satisfies Prisma.TruckAssignmentWhereInput;

/** How long staff keep seeing their decided asks on the fleet page. */
const DECIDED_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

const loadRequestSelect = {
  id: true,
  quoteRequestId: true,
  vehicleId: true,
  loadKg: true,
  status: true,
  createdAt: true,
  quoteRequest: { select: { reference: true, material: true, dedicated: true } },
  vehicle: { select: { plateNumber: true } },
  requestedBy: { select: { name: true } },
  decidedBy: { select: { name: true } },
} satisfies Prisma.LoadRequestSelect;

function toFleetLoadRequest(row: Prisma.LoadRequestGetPayload<{ select: typeof loadRequestSelect }>): FleetLoadRequest {
  return {
    id: row.id,
    quoteId: row.quoteRequestId,
    reference: row.quoteRequest.reference,
    material: row.quoteRequest.material,
    loadKg: row.loadKg,
    dedicated: row.quoteRequest.dedicated,
    truckId: row.vehicleId,
    plateNumber: row.vehicle.plateNumber,
    requestedBy: row.requestedBy?.name ?? null,
    createdAt: row.createdAt.toISOString(),
    status: row.status,
    decidedBy: row.decidedBy?.name ?? null,
  };
}

/** The asks a team member sees: admins every pending one; staff their own, pending or recently decided. */
function loadRequestsFor(user: User): Prisma.LoadRequestWhereInput {
  if (user.role === "ADMIN") return { status: "PENDING" };
  return {
    quoteRequest: visibleTo(user),
    OR: [{ status: "PENDING" }, { decidedAt: { gte: new Date(Date.now() - DECIDED_SHOWN_MS) } }],
  };
}

export async function getFleetBoard(): Promise<FleetBoard> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  const user = await requireUser();
  const canManage = user.role === "ADMIN";
  // The clients of the quoted requests this team member may see: their company names and
  // addresses go on those requests' loads, and nowhere else.
  const clientsInPlay = { quoteRequests: { some: { status: "QUOTED", ...visibleTo(user) } } } satisfies Prisma.ClientWhereInput;
  // One round trip: everything runs together, joined up here rather than in the database.
  // Every quoted request is read, because staff still need the weight and temperature of
  // the loads that are not theirs; `mine` says which ones they may see in full.
  const [vehicles, onBoard, placed, quoted, mine, requests, clients, clientEmails] = await Promise.all([
    db().vehicle.findMany({ orderBy: [{ capacityKg: "asc" }, { plateNumber: "asc" }], select: vehicleSelect }),
    db().truckAssignment.findMany({
      where: ON_BOARD,
      orderBy: { createdAt: "asc" },
      select: { id: true, vehicleId: true, quoteRequestId: true, loadKg: true },
    }),
    db().truckAssignment.groupBy({
      by: ["quoteRequestId"],
      where: { quoteRequest: { status: "QUOTED" } },
      _sum: { loadKg: true },
      _count: { _all: true },
    }),
    db().quoteRequest.findMany({ where: { status: "QUOTED" }, orderBy: { createdAt: "asc" }, select: orderSelect }),
    canManage
      ? null
      : db().quoteRequest.findMany({ where: { status: "QUOTED", ...visibleTo(user) }, select: { id: true } }),
    db().loadRequest.findMany({ where: loadRequestsFor(user), orderBy: { createdAt: "asc" }, select: loadRequestSelect }),
    db().client.findMany({ where: clientsInPlay, select: { id: true, companyName: true } }),
    db().clientEmail.findMany({
      where: { client: clientsInPlay },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { clientId: true, email: true },
    }),
  ]);

  // The queue runs in order of each request's first date, pickup or delivery; undated ones
  // last, oldest first. (The sort keeps the order they were read in for equal dates.)
  const dates = (order: (typeof quoted)[number]) => ({
    pickupDate: order.pickupDate ? toIsoDate(order.pickupDate) : null,
    deliveryDate: order.deliveryDate ? toIsoDate(order.deliveryDate) : null,
  });
  const UNDATED = "9999-12-31";
  const orders = quoted
    .map((order) => ({ order, first: earliestDate(dates(order)) ?? UNDATED }))
    .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0))
    .map(({ order }) => order);

  const visibleIds = mine ? new Set(mine.map((order) => order.id)) : null;
  const isVisible = (quoteId: string) => visibleIds === null || visibleIds.has(quoteId);
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  const placedByOrder = new Map(placed.map((row) => [row.quoteRequestId, { kg: row._sum.loadKg ?? 0, trucks: row._count._all }]));
  const companyByClient = new Map(clients.map((client) => [client.id, client.companyName]));
  const emailsByClient = new Map<string, string[]>();
  for (const { clientId, email } of clientEmails) emailsByClient.set(clientId, [...(emailsByClient.get(clientId) ?? []), email]);
  /** The request's own company name, or its client's. */
  const companyOf = (order: (typeof quoted)[number]) =>
    order.companyName ?? (order.clientId ? (companyByClient.get(order.clientId) ?? null) : null);
  /** Everyone its emails go to, as `quoteRecipients` works it out: the client's addresses, then its own. */
  const emailsOf = (order: (typeof quoted)[number]) =>
    recipientList([...(order.clientId ? (emailsByClient.get(order.clientId) ?? []) : []), ...(order.email ? [order.email] : [])]);

  const loadRequests = requests.map(toFleetLoadRequest);
  const requestedByOrder = new Map<string, number>();
  for (const request of loadRequests) {
    if (request.status !== "PENDING") continue;
    requestedByOrder.set(request.quoteId, (requestedByOrder.get(request.quoteId) ?? 0) + request.loadKg);
  }
  const loadsByTruck = new Map<string, FleetLoad[]>();

  for (const assignment of onBoard) {
    const order = ordersById.get(assignment.quoteRequestId);
    if (!order) continue;
    const loads = loadsByTruck.get(assignment.vehicleId) ?? [];
    loads.push(
      isVisible(order.id)
        ? {
            assignmentId: assignment.id,
            visible: true,
            quoteId: order.id,
            reference: order.reference,
            loadKg: assignment.loadKg,
            quantityKg: order.dedicated ? null : order.quantityKg,
            dedicated: order.dedicated,
            loadDescription: order.loadDescription,
            material: order.material,
            originCity: order.originCity,
            destinationCity: order.destinationCity,
            ...dates(order),
            contactName: order.contactName,
            companyName: companyOf(order),
            phone: order.phone,
            email: order.email,
            emails: emailsOf(order),
          }
        : {
            // Someone else's customer: how much it weighs (or that it has the whole truck) and
            // how cold it travels, nothing more.
            assignmentId: assignment.id,
            visible: false,
            quoteId: `hidden-${assignment.id}`,
            reference: "",
            loadKg: assignment.loadKg,
            quantityKg: assignment.loadKg,
            dedicated: order.dedicated,
            loadDescription: null,
            material: order.material,
            originCity: "",
            destinationCity: "",
            pickupDate: null,
            deliveryDate: null,
            contactName: "",
            companyName: null,
            phone: "",
            email: null,
            emails: [],
          },
    );
    loadsByTruck.set(assignment.vehicleId, loads);
  }

  const trucks = vehicles.map((vehicle): FleetTruck => {
    const loads = loadsByTruck.get(vehicle.id) ?? [];
    return {
      ...vehicle,
      tripStartedAt: vehicle.tripStartedAt?.toISOString() ?? null,
      trackingUrlSetAt: vehicle.trackingUrlSetAt?.toISOString() ?? null,
      usedKg: loads.reduce((sum, load) => sum + load.loadKg, 0),
      loads,
    };
  });

  const visibleOrders = orders
    .filter((order) => isVisible(order.id))
    .map((order): WaitingOrder => {
      const onTrucks = placedByOrder.get(order.id);
      return {
        id: order.id,
        reference: order.reference,
        material: order.material,
        quantityKg: order.dedicated ? null : order.quantityKg,
        dedicated: order.dedicated,
        loadDescription: order.loadDescription,
        // A dedicated booking has no weight to place or to ask for: its trucks are counted instead.
        assignedKg: order.dedicated ? 0 : (onTrucks?.kg ?? 0),
        requestedKg: order.dedicated ? 0 : (requestedByOrder.get(order.id) ?? 0),
        truckCount: onTrucks?.trucks ?? 0,
        originCity: order.originCity,
        destinationCity: order.destinationCity,
        ...dates(order),
        contactName: order.contactName,
        companyName: companyOf(order),
        phone: order.phone,
        email: order.email,
      };
    });

  return {
    canManage,
    trucks,
    waiting: visibleOrders.filter(isWaiting),
    dedicatedPlaced: visibleOrders.filter((order) => order.dedicated && !isWaiting(order)),
    loadRequests,
    quotedCount: visibleOrders.length,
    today: dateInIndia(),
  };
}

/** Asks waiting for an admin, for the badge on the Fleet link. Admins only; staff get 0. */
export async function countPendingLoadRequests(): Promise<number> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  const user = await requireUser();
  if (user.role !== "ADMIN") return 0;
  return db().loadRequest.count({ where: { status: "PENDING" } });
}

export type QuoteAssignment = {
  id: string;
  /** Weight on this truck. For a dedicated booking, the truck's whole payload. */
  loadKg: number;
  /** When the truck was allotted. */
  createdAt: Date;
  deliveredAt: Date | null;
  vehicleId: string;
  plateNumber: string;
  capacityKg: number;
  status: TruckStatus;
  driverName: string | null;
  driverPhone: string | null;
  /** When the trip carrying this load started. Null before it leaves, and once it is delivered. */
  tripStartedAt: Date | null;
  /** The truck's live location link, only while the load is on board and the link is young enough to work. */
  trackingUrl: string | null;
};

/**
 * What a `QuoteAssignment` is read from. Shared with the client portal, which reads a client's
 * own requests with its own session check and scoping: this only says which columns.
 */
export const quoteAssignmentSelect = {
  id: true,
  loadKg: true,
  createdAt: true,
  deliveredAt: true,
  vehicleId: true,
  vehicle: {
    select: {
      plateNumber: true,
      capacityKg: true,
      status: true,
      driverName: true,
      driverPhone: true,
      tripStartedAt: true,
      trackingUrl: true,
      trackingUrlSetAt: true,
    },
  },
} satisfies Prisma.TruckAssignmentSelect;

/**
 * A stored assignment as a `QuoteAssignment`. The truck's trip and link belong to this load
 * only while it is on board (a delivered load's truck may be out again with someone else's),
 * and the link only while it is young enough to work.
 */
export function toQuoteAssignment(
  { vehicle: { tripStartedAt, trackingUrl, trackingUrlSetAt, ...vehicle }, ...row }: Prisma.TruckAssignmentGetPayload<{ select: typeof quoteAssignmentSelect }>,
  now = Date.now(),
): QuoteAssignment {
  const onBoard = row.deliveredAt === null;
  return {
    ...row,
    ...vehicle,
    tripStartedAt: onBoard && vehicle.status === "ON_TRIP" ? tripStartedAt : null,
    trackingUrl: onBoard && trackingUrl && isTrackingLinkFresh(trackingUrlSetAt, now) ? trackingUrl : null,
  };
}

/** The trucks a request is on, or was delivered by, for its detail page. */
export async function getQuoteAssignments(quoteId: string): Promise<QuoteAssignment[]> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  const user = await requireUser();
  const rows = await db().truckAssignment.findMany({
    where: { quoteRequestId: quoteId, quoteRequest: visibleTo(user) },
    orderBy: { createdAt: "asc" },
    select: quoteAssignmentSelect,
  });
  return rows.map((row) => toQuoteAssignment(row));
}

/** A request's asks for a truck still waiting for an admin, for its detail page. */
export async function getQuoteLoadRequests(quoteId: string): Promise<FleetLoadRequest[]> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  const user = await requireUser();
  const rows = await db().loadRequest.findMany({
    where: { quoteRequestId: quoteId, status: "PENDING", quoteRequest: visibleTo(user) },
    orderBy: { createdAt: "asc" },
    select: loadRequestSelect,
  });
  return rows.map(toFleetLoadRequest);
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

type LockedTruck = { plate_number: string; capacity_kg: number; status: TruckStatus; used_kg: number; loads: number };

/** Locks a truck's row and reads what is on board. */
async function lockTruck(tx: Prisma.TransactionClient, vehicleId: string): Promise<LockedTruck | undefined> {
  const [truck] = await tx.$queryRaw<LockedTruck[]>`
    SELECT v.plate_number, v.capacity_kg, v.status::text AS status,
      COALESCE((SELECT SUM(a.load_kg) FROM truck_assignments a JOIN quote_requests q ON q.id = a.quote_request_id
        WHERE a.vehicle_id = v.id AND a.delivered_at IS NULL AND q.status = 'QUOTED'), 0)::int AS used_kg,
      (SELECT COUNT(*) FROM truck_assignments a JOIN quote_requests q ON q.id = a.quote_request_id
        WHERE a.vehicle_id = v.id AND a.delivered_at IS NULL AND q.status = 'QUOTED')::int AS loads
    FROM vehicles v WHERE v.id = ${vehicleId}
    FOR UPDATE OF v`;
  return truck;
}

type LockedOrder = {
  reference: string;
  status: string;
  material: MaterialId;
  /** Null on a dedicated booking, which has no weight. */
  quantity_kg: number | null;
  dedicated: boolean;
  placed_kg: number;
};

/** Locks a request's row and reads how much of it is already on trucks or delivered. */
async function lockOrder(tx: Prisma.TransactionClient, quoteId: string): Promise<LockedOrder | undefined> {
  const [order] = await tx.$queryRaw<LockedOrder[]>`
    SELECT q.reference, q.status::text AS status, q.material::text AS material, q.quantity_kg, q.dedicated,
      COALESCE((SELECT SUM(a.load_kg) FROM truck_assignments a WHERE a.quote_request_id = q.id), 0)::int AS placed_kg
    FROM quote_requests q WHERE q.id = ${quoteId}
    FOR UPDATE OF q`;
  return order;
}

const NOT_QUOTED = "Only quoted (booked) requests go on trucks. Set it to Quoted first, with its price and a pickup or delivery date.";
const GONE_TRUCK = "This truck is no longer in the fleet.";
const NO_WEIGHT = "Enter the weight to load in whole kilograms.";
/** How a dedicated booking's load reads on the timeline, where a weighed one gives its kilograms. */
const WHOLE = "(whole truck)";

/** Whether a request already has a load on board this truck. A dedicated booking takes a truck once. */
async function isOnBoard(tx: Prisma.TransactionClient, vehicleId: string, quoteId: string): Promise<boolean> {
  const existing = await tx.truckAssignment.findFirst({ where: { vehicleId, quoteRequestId: quoteId, deliveredAt: null }, select: { id: true } });
  return existing !== null;
}

/** "It already has a load on board." for a truck given whole to a dedicated booking while it carries something. */
function sharedNote(loads: number): string {
  return loads === 0 ? "" : ` It already has ${loads === 1 ? "a load" : `${loads} loads`} on board.`;
}

function cannotLoad(plate: string, status: TruckStatus): string | null {
  if (status === "ON_TRIP") return `${plate} is on a trip. End the trip first, or choose another truck.`;
  if (status === "MAINTENANCE") return `${plate} is in maintenance.`;
  return null;
}

function overNote(capacityKg: number, afterKg: number): string {
  return afterKg > capacityKg ? `, ${formatKg(afterKg - capacityKg)} over its payload` : "";
}

/** Adds weight to the truck's load for this request, or starts one. */
async function putOnTruck(tx: Prisma.TransactionClient, vehicleId: string, quoteId: string, kg: number) {
  const existing = await tx.truckAssignment.findFirst({
    where: { vehicleId, quoteRequestId: quoteId, deliveredAt: null },
    select: { id: true },
  });
  if (existing) {
    await tx.truckAssignment.update({ where: { id: existing.id }, data: { loadKg: { increment: kg } } });
  } else {
    await tx.truckAssignment.create({ data: { vehicleId, quoteRequestId: quoteId, loadKg: kg } });
  }
}

export async function addVehicle(input: VehicleInput): Promise<FleetOutcome> {
  await requireAdmin();
  try {
    await db().vehicle.create({ data: input });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: `${formatPlate(input.plateNumber)} is already in the fleet.` };
    throw error;
  }
  return { ok: true, message: `${formatPlate(input.plateNumber)} added to the fleet.` };
}

export async function updateVehicle(id: string, input: VehicleInput): Promise<FleetOutcome> {
  await requireAdmin();
  try {
    const found = await db().$transaction(async (tx) => {
      const { count } = await tx.vehicle.updateMany({ where: { id }, data: input });
      if (count === 0) return false;
      // A dedicated load is the whole truck: if the payload is corrected, the load on board follows.
      await tx.truckAssignment.updateMany({
        where: { vehicleId: id, deliveredAt: null, loadKg: { not: input.capacityKg }, quoteRequest: { dedicated: true } },
        data: { loadKg: input.capacityKg },
      });
      return true;
    });
    if (!found) return { ok: false, error: GONE_TRUCK };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, error: `${formatPlate(input.plateNumber)} is already in the fleet.` };
    throw error;
  }
  return { ok: true, message: `${formatPlate(input.plateNumber)} saved.` };
}

/** Available or in maintenance. Trips have their own start and end. */
export async function setVehicleStatus(id: string, status: "AVAILABLE" | "MAINTENANCE"): Promise<FleetOutcome> {
  await requireAdmin();
  return db().$transaction(async (tx) => {
    const truck = await lockTruck(tx, id);
    if (!truck) return { ok: false, error: GONE_TRUCK };
    const plate = formatPlate(truck.plate_number);
    if (truck.status === "ON_TRIP") return { ok: false, error: `${plate} is on a trip. End the trip first.` };
    if (status === "MAINTENANCE" && truck.loads > 0) {
      return { ok: false, error: `${plate} has ${truck.loads === 1 ? "a load" : `${truck.loads} loads`} on board. Take them off or move them first.` };
    }
    await tx.vehicle.update({ where: { id }, data: { status } });
    return { ok: true, message: status === "MAINTENANCE" ? `${plate} is in maintenance.` : `${plate} is available.` };
  });
}

export async function deleteVehicle(id: string): Promise<FleetOutcome> {
  await requireAdmin();
  return db().$transaction(async (tx) => {
    const truck = await lockTruck(tx, id);
    if (!truck) return { ok: false, error: GONE_TRUCK };
    const plate = formatPlate(truck.plate_number);
    if (truck.status === "ON_TRIP") return { ok: false, error: `${plate} is on a trip. End the trip first.` };
    if (truck.loads > 0) {
      return { ok: false, error: `${plate} has ${truck.loads === 1 ? "a load" : `${truck.loads} loads`} on board. Take them off or move them first.` };
    }
    // Past trips go with it; each request's timeline still records which truck it was on.
    await tx.vehicle.delete({ where: { id } });
    return { ok: true, message: `${plate} removed from the fleet.` };
  });
}

/**
 * Saves a truck's live location link (from its GPS tracker; such links last about two weeks),
 * or removes it with null. Customers get it in the email about their truck. Admins only.
 */
export async function setTruckTrackingLink(vehicleId: string, url: string | null): Promise<FleetOutcome> {
  await requireAdmin();
  const vehicle = await db().vehicle.findUnique({ where: { id: vehicleId }, select: { plateNumber: true, trackingUrl: true } });
  if (!vehicle) return { ok: false, error: GONE_TRUCK };
  const plate = formatPlate(vehicle.plateNumber);
  if (vehicle.trackingUrl === url) return { ok: true, message: `${plate}'s tracking link is already that one.` };
  await db().vehicle.update({ where: { id: vehicleId }, data: { trackingUrl: url, trackingUrlSetAt: url ? new Date() : null } });
  return { ok: true, message: url ? `Tracking link saved for ${plate}.` : `Tracking link removed from ${plate}.` };
}

/**
 * Puts `kg` of a quoted request on a truck, inside the caller's transaction. Checks
 * everything before writing anything, so a refusal leaves the database as it was. The request's
 * row is locked first (as in every function here), so two people placing the same request at
 * once cannot place more than it weighs. `because` ends the timeline entry, e.g. "as Priya asked".
 *
 * A dedicated booking takes the whole truck: `kg` is ignored, whatever the browser sent, and
 * the load is the locked truck's payload. It can have several trucks, but each only once.
 */
async function placeLoad(
  tx: Prisma.TransactionClient,
  authorId: string,
  quoteId: string,
  vehicleId: string,
  kg: number | null,
  because = "",
): Promise<FleetOutcome> {
  const order = await lockOrder(tx, quoteId);
  if (!order) return { ok: false, error: "This request no longer exists." };
  if (order.status !== "QUOTED") return { ok: false, error: NOT_QUOTED };

  if (order.dedicated) {
    const truck = await lockTruck(tx, vehicleId);
    if (!truck) return { ok: false, error: GONE_TRUCK };
    const plate = formatPlate(truck.plate_number);
    const refusal = cannotLoad(plate, truck.status);
    if (refusal) return { ok: false, error: refusal };
    if (await isOnBoard(tx, vehicleId, quoteId)) return { ok: false, error: `${order.reference} already has ${plate}.` };

    await tx.truckAssignment.create({ data: { vehicleId, quoteRequestId: quoteId, loadKg: truck.capacity_kg } });
    await tx.quoteActivity.create({
      data: { quoteRequestId: quoteId, authorId, type: "ASSIGNMENT", body: `Placed on ${plate} ${WHOLE}${because}` },
    });
    return { ok: true, message: `${order.reference} has the whole of ${plate}.${sharedNote(truck.loads)}` };
  }

  if (kg === null) return { ok: false, error: NO_WEIGHT };
  const remaining = (order.quantity_kg ?? 0) - order.placed_kg;
  if (remaining <= 0) return { ok: false, error: `${order.reference} is already on trucks.` };
  if (kg > remaining) return { ok: false, error: `Only ${formatKg(remaining)} of ${order.reference} is left to place.` };

  const truck = await lockTruck(tx, vehicleId);
  if (!truck) return { ok: false, error: GONE_TRUCK };
  const plate = formatPlate(truck.plate_number);
  const refusal = cannotLoad(plate, truck.status);
  if (refusal) return { ok: false, error: refusal };

  await putOnTruck(tx, vehicleId, quoteId, kg);
  const over = overNote(truck.capacity_kg, truck.used_kg + kg);
  await tx.quoteActivity.create({
    data: { quoteRequestId: quoteId, authorId, type: "ASSIGNMENT", body: `Placed ${formatKg(kg)} on ${plate}${over}${because}` },
  });

  const left = remaining - kg;
  return {
    ok: true,
    message: `${formatKg(kg)} of ${order.reference} on ${plate}${over}.${left > 0 ? ` ${formatKg(left)} still to place.` : ""}`,
  };
}

/**
 * Puts `kg` of a quoted request on a truck, or the whole truck for a dedicated booking (`kg` is
 * then ignored and may be null). Admins only.
 */
export async function assignLoad(quoteId: string, vehicleId: string, kg: number | null): Promise<FleetOutcome> {
  const admin = await requireAdmin();
  return db().$transaction((tx) => placeLoad(tx, admin.id, quoteId, vehicleId, kg));
}

type LockedRequest = { status: LoadRequestStatus; quote_request_id: string; vehicle_id: string; load_kg: number; requested_by_id: string | null };

/** Locks an ask's row, so it is approved, declined or withdrawn once. */
async function lockLoadRequest(tx: Prisma.TransactionClient, id: string): Promise<LockedRequest | undefined> {
  const [request] = await tx.$queryRaw<LockedRequest[]>`
    SELECT status::text AS status, quote_request_id, vehicle_id, load_kg, requested_by_id
    FROM load_requests WHERE id = ${id}
    FOR UPDATE`;
  return request;
}

const DECIDED = "This ask has already been dealt with.";

/**
 * A staff member asks for `kg` of one of their quoted requests to go on a truck. Nothing is
 * placed until an admin approves. What they can ask for is what is left to place, less what
 * their earlier asks are already waiting for.
 *
 * For a dedicated booking the ask is for the whole truck: `kg` is ignored and the truck's
 * payload is recorded. There is no weight left to work out, so only a second ask for the same
 * truck is refused (or one for a truck the booking already has).
 */
export async function requestLoad(quoteId: string, vehicleId: string, kg: number | null): Promise<FleetOutcome> {
  const user = await requireUser();
  return db().$transaction(async (tx) => {
    const order = await lockOrder(tx, quoteId);
    const mine = order && (await tx.quoteRequest.findFirst({ where: { id: quoteId, ...visibleTo(user) }, select: { id: true } }));
    if (!order || !mine) return { ok: false, error: "This request no longer exists." };
    if (order.status !== "QUOTED") return { ok: false, error: NOT_QUOTED };

    if (!order.dedicated) {
      if (kg === null) return { ok: false, error: NO_WEIGHT };
      const waiting = await tx.loadRequest.aggregate({ where: { quoteRequestId: quoteId, status: "PENDING" }, _sum: { loadKg: true } });
      const asked = waiting._sum.loadKg ?? 0;
      const remaining = (order.quantity_kg ?? 0) - order.placed_kg - asked;
      if (remaining <= 0) {
        return { ok: false, error: asked > 0 ? `All of ${order.reference} is already waiting for approval.` : `${order.reference} is already on trucks.` };
      }
      if (kg > remaining) {
        return { ok: false, error: `Only ${formatKg(remaining)} of ${order.reference} is left to ask for${asked > 0 ? ` (${formatKg(asked)} is waiting for approval)` : ""}.` };
      }
    }

    const truck = await tx.vehicle.findUnique({ where: { id: vehicleId }, select: { plateNumber: true, status: true, capacityKg: true } });
    if (!truck) return { ok: false, error: GONE_TRUCK };
    const plate = formatPlate(truck.plateNumber);
    const refusal = cannotLoad(plate, truck.status);
    if (refusal) return { ok: false, error: refusal };

    if (order.dedicated) {
      if (await isOnBoard(tx, vehicleId, quoteId)) return { ok: false, error: `${order.reference} already has ${plate}.` };
      const asked = await tx.loadRequest.findFirst({ where: { quoteRequestId: quoteId, vehicleId, status: "PENDING" }, select: { id: true } });
      if (asked) return { ok: false, error: `${plate} is already asked for ${order.reference} and waiting for approval.` };

      await tx.loadRequest.create({ data: { quoteRequestId: quoteId, vehicleId, loadKg: truck.capacityKg, requestedById: user.id } });
      await tx.quoteActivity.create({
        data: { quoteRequestId: quoteId, authorId: user.id, type: "ASSIGNMENT", body: `Asked for ${plate} ${WHOLE}, waiting for an admin` },
      });
      return { ok: true, message: `Asked for ${plate} for ${order.reference}. An admin will approve it.` };
    }

    // Checked above for a weighed request; said again for the compiler.
    if (kg === null) return { ok: false, error: NO_WEIGHT };
    await tx.loadRequest.create({ data: { quoteRequestId: quoteId, vehicleId, loadKg: kg, requestedById: user.id } });
    await tx.quoteActivity.create({
      data: { quoteRequestId: quoteId, authorId: user.id, type: "ASSIGNMENT", body: `Asked for ${formatKg(kg)} on ${plate}, waiting for an admin` },
    });
    return { ok: true, message: `Asked for ${formatKg(kg)} of ${order.reference} on ${plate}. An admin will approve it.` };
  });
}

/** Withdraws an ask still waiting. Whoever can see the request can withdraw it. */
export async function cancelLoadRequest(id: string): Promise<FleetOutcome> {
  const user = await requireUser();
  return db().$transaction(async (tx) => {
    const request = await lockLoadRequest(tx, id);
    const mine =
      request &&
      (await tx.quoteRequest.findFirst({ where: { id: request.quote_request_id, ...visibleTo(user) }, select: { reference: true, dedicated: true } }));
    if (!request || !mine) return { ok: false, error: "That ask no longer exists." };
    if (request.status !== "PENDING") return { ok: false, error: DECIDED };

    const truck = await tx.vehicle.findUnique({ where: { id: request.vehicle_id }, select: { plateNumber: true } });
    const plate = truck ? formatPlate(truck.plateNumber) : "the truck";
    await tx.loadRequest.update({ where: { id }, data: { status: "CANCELLED", decidedById: user.id, decidedAt: new Date() } });
    await tx.quoteActivity.create({
      data: {
        quoteRequestId: request.quote_request_id,
        authorId: user.id,
        type: "ASSIGNMENT",
        body: mine.dedicated ? `Withdrew the ask for ${plate} ${WHOLE}` : `Withdrew the ask for ${formatKg(request.load_kg)} on ${plate}`,
      },
    });
    return { ok: true, message: `Ask for ${mine.reference} withdrawn.` };
  });
}

/**
 * Approves an ask: the load goes on the truck, with every check a direct placement has. For a
 * dedicated booking that is the whole truck at its payload now, whatever was recorded when it
 * was asked. Admins only.
 */
export async function approveLoadRequest(id: string): Promise<FleetOutcome> {
  const admin = await requireAdmin();
  return db().$transaction(async (tx) => {
    const request = await lockLoadRequest(tx, id);
    if (!request) return { ok: false, error: "That ask no longer exists." };
    if (request.status !== "PENDING") return { ok: false, error: DECIDED };

    const asker = request.requested_by_id
      ? await tx.adminUser.findUnique({ where: { id: request.requested_by_id }, select: { name: true } })
      : null;
    const placed = await placeLoad(tx, admin.id, request.quote_request_id, request.vehicle_id, request.load_kg, asker ? `, as ${asker.name} asked` : "");
    // Left waiting when the load cannot go on (the truck left on a trip, say): decline it instead.
    if (!placed.ok) return placed;

    await tx.loadRequest.update({ where: { id }, data: { status: "APPROVED", decidedById: admin.id, decidedAt: new Date() } });
    return { ok: true, message: `Approved. ${placed.message}` };
  });
}

/** Declines an ask. The request keeps waiting for a truck. Admins only. */
export async function declineLoadRequest(id: string): Promise<FleetOutcome> {
  const admin = await requireAdmin();
  return db().$transaction(async (tx) => {
    const request = await lockLoadRequest(tx, id);
    if (!request) return { ok: false, error: "That ask no longer exists." };
    if (request.status !== "PENDING") return { ok: false, error: DECIDED };

    const [truck, asker, order] = await Promise.all([
      tx.vehicle.findUnique({ where: { id: request.vehicle_id }, select: { plateNumber: true } }),
      request.requested_by_id ? tx.adminUser.findUnique({ where: { id: request.requested_by_id }, select: { name: true } }) : null,
      tx.quoteRequest.findUnique({ where: { id: request.quote_request_id }, select: { reference: true, dedicated: true } }),
    ]);
    const plate = truck ? formatPlate(truck.plateNumber) : "the truck";
    await tx.loadRequest.update({ where: { id }, data: { status: "DECLINED", decidedById: admin.id, decidedAt: new Date() } });
    await tx.quoteActivity.create({
      data: {
        quoteRequestId: request.quote_request_id,
        authorId: admin.id,
        type: "ASSIGNMENT",
        body: `Declined ${asker ? `${asker.name}'s` : "the"} ask for ${order?.dedicated ? `${plate} ${WHOLE}` : `${formatKg(request.load_kg)} on ${plate}`}`,
      },
    });
    return { ok: true, message: `Declined the ask for ${order?.reference ?? "the request"} on ${plate}.` };
  });
}

/**
 * Takes a load off its truck. The request stays Quoted and waits for a truck again; a dedicated
 * booking that has other trucks keeps those and stays out of the queue.
 */
export async function unassignLoad(assignmentId: string): Promise<FleetOutcome> {
  const admin = await requireAdmin();
  return db().$transaction(async (tx) => {
    const assignment = await tx.truckAssignment.findUnique({
      where: { id: assignmentId },
      select: { quoteRequestId: true, loadKg: true, deliveredAt: true, vehicle: { select: { plateNumber: true } } },
    });
    if (!assignment || assignment.deliveredAt) return { ok: false, error: "That load is no longer on the truck." };
    const order = await lockOrder(tx, assignment.quoteRequestId);
    const plate = formatPlate(assignment.vehicle.plateNumber);

    // Deleted by its id and still on board, so a second click, or one that lost a race with
    // End trip, finds nothing instead of writing the timeline twice.
    const { count } = await tx.truckAssignment.deleteMany({ where: { id: assignmentId, deliveredAt: null } });
    if (count === 0) return { ok: false, error: "That load is no longer on the truck." };
    await tx.quoteActivity.create({
      data: {
        quoteRequestId: assignment.quoteRequestId,
        authorId: admin.id,
        type: "ASSIGNMENT",
        body: order?.dedicated ? `Taken off ${plate}` : `Took ${formatKg(assignment.loadKg)} off ${plate}`,
      },
    });

    const reference = order?.reference ?? "The load";
    if (order?.dedicated) {
      const others = await tx.truckAssignment.count({ where: { quoteRequestId: assignment.quoteRequestId } });
      if (others > 0) {
        return { ok: true, message: `${reference} taken off ${plate}. It keeps its other ${others === 1 ? "truck" : `${others} trucks`}.` };
      }
    }
    return { ok: true, message: `${reference} taken off ${plate}. It is waiting for a truck again.` };
  });
}

/**
 * Moves a whole load from its truck to another. A dedicated booking fills whichever truck it
 * is on, so its load becomes the new truck's payload.
 */
export async function moveLoad(assignmentId: string, toVehicleId: string): Promise<FleetOutcome> {
  const admin = await requireAdmin();
  return db().$transaction(async (tx) => {
    const assignment = await tx.truckAssignment.findUnique({
      where: { id: assignmentId },
      select: { quoteRequestId: true, vehicleId: true, loadKg: true, deliveredAt: true, vehicle: { select: { plateNumber: true } } },
    });
    if (!assignment || assignment.deliveredAt) return { ok: false, error: "That load is no longer on the truck." };
    if (assignment.vehicleId === toVehicleId) return { ok: false, error: "The load is already on that truck." };
    const order = await lockOrder(tx, assignment.quoteRequestId);
    if (!order) return { ok: false, error: "This request no longer exists." };

    const target = await lockTruck(tx, toVehicleId);
    if (!target) return { ok: false, error: GONE_TRUCK };
    const from = formatPlate(assignment.vehicle.plateNumber);
    const to = formatPlate(target.plate_number);
    const refusal = cannotLoad(to, target.status);
    if (refusal) return { ok: false, error: refusal };
    if (order.dedicated && (await isOnBoard(tx, toVehicleId, assignment.quoteRequestId))) {
      return { ok: false, error: `${order.reference} already has ${to}.` };
    }

    // As in unassignLoad: gone already means someone else moved it, took it off or ended the trip.
    const { count } = await tx.truckAssignment.deleteMany({ where: { id: assignmentId, deliveredAt: null } });
    if (count === 0) return { ok: false, error: "That load is no longer on the truck." };

    if (order.dedicated) {
      await tx.truckAssignment.create({ data: { vehicleId: toVehicleId, quoteRequestId: assignment.quoteRequestId, loadKg: target.capacity_kg } });
      await tx.quoteActivity.create({
        data: { quoteRequestId: assignment.quoteRequestId, authorId: admin.id, type: "ASSIGNMENT", body: `Moved from ${from} to ${to}` },
      });
      return { ok: true, message: `${order.reference} moved from ${from} to ${to}.${sharedNote(target.loads)}` };
    }

    await putOnTruck(tx, toVehicleId, assignment.quoteRequestId, assignment.loadKg);
    const over = overNote(target.capacity_kg, target.used_kg + assignment.loadKg);
    await tx.quoteActivity.create({
      data: {
        quoteRequestId: assignment.quoteRequestId,
        authorId: admin.id,
        type: "ASSIGNMENT",
        body: `Moved ${formatKg(assignment.loadKg)} from ${from} to ${to}${over}`,
      },
    });
    return { ok: true, message: `${order.reference} moved from ${from} to ${to}${over}.` };
  });
}

/** A trip that has just started: `startedAt` identifies it, for emailing the customers on board afterwards. */
export type TripStart = { ok: true; message: string; startedAt: Date } | { ok: false; error: string };

/**
 * Starts a loaded truck's trip. `trackingUrl` is the live location link typed with it: a link
 * is saved on the truck first (so the "on the road" email carries it), null removes the saved
 * one, and left out the truck's link stays as it is. The customers are emailed afterwards, by
 * the caller (`notifyTripStarted` in ./notices), so a mail problem cannot hold up the trip.
 */
export async function startTrip(vehicleId: string, trackingUrl?: string | null): Promise<TripStart> {
  const admin = await requireAdmin();
  return db().$transaction(async (tx): Promise<TripStart> => {
    const truck = await lockTruck(tx, vehicleId);
    if (!truck) return { ok: false, error: GONE_TRUCK };
    const plate = formatPlate(truck.plate_number);
    if (truck.status !== "AVAILABLE") {
      return { ok: false, error: truck.status === "ON_TRIP" ? `${plate} is already on a trip.` : `${plate} is in maintenance.` };
    }
    if (truck.loads === 0) return { ok: false, error: `Nothing is on ${plate} yet.` };

    const loads = await tx.truckAssignment.findMany({
      where: { vehicleId, ...ON_BOARD },
      select: { quoteRequestId: true, loadKg: true, quoteRequest: { select: { dedicated: true } } },
    });
    const startedAt = new Date();
    let link: Prisma.VehicleUpdateInput = {};
    if (trackingUrl === null) {
      link = { trackingUrl: null, trackingUrlSetAt: null };
    } else if (trackingUrl !== undefined) {
      const saved = await tx.vehicle.findUnique({ where: { id: vehicleId }, select: { trackingUrl: true, trackingUrlSetAt: true } });
      // The same link, still young enough to work, keeps its age; anything else counts as set now.
      const kept = saved?.trackingUrl === trackingUrl && isTrackingLinkFresh(saved.trackingUrlSetAt, startedAt.getTime());
      if (!kept) link = { trackingUrl, trackingUrlSetAt: startedAt };
    }
    await tx.vehicle.update({ where: { id: vehicleId }, data: { status: "ON_TRIP", tripStartedAt: startedAt, ...link } });
    await tx.quoteActivity.createMany({
      data: loads.map((load) => ({
        quoteRequestId: load.quoteRequestId,
        authorId: admin.id,
        type: "ASSIGNMENT" as const,
        body: load.quoteRequest.dedicated ? `On the road: ${plate} ${WHOLE}` : `On the road: ${formatKg(load.loadKg)} on ${plate}`,
      })),
    });
    return { ok: true, message: `${plate} is on its trip with ${loads.length === 1 ? "1 load" : `${loads.length} loads`}.`, startedAt };
  });
}

/**
 * Emails a truck's tracking link to the chosen customers (`quoteIds`) among those with loads on
 * board, and notes each email on the request's timeline. Each request's email goes, in one
 * send, to everyone its emails go to: every address of its client and the request's own.
 * Customers with no address at all get the link on WhatsApp, from the board. Can be sent again,
 * for example with a new link. A link that went out is also kept as the truck's live location
 * link, so the panel and the client portal show the one the customers were sent.
 */
export async function sendTrackingLink(vehicleId: string, url: string, quoteIds: string[]): Promise<FleetOutcome> {
  const admin = await requireAdmin();
  const [vehicle, onBoard, { business }] = await Promise.all([
    db().vehicle.findUnique({ where: { id: vehicleId }, select: { plateNumber: true, trackingUrl: true, trackingUrlSetAt: true } }),
    db().truckAssignment.findMany({
      where: { vehicleId, quoteRequestId: { in: quoteIds }, ...ON_BOARD },
      orderBy: { createdAt: "asc" },
      select: {
        loadKg: true,
        quoteRequest: {
          select: { id: true, reference: true, contactName: true, email: true, clientId: true, dedicated: true, originCity: true, destinationCity: true },
        },
      },
    }),
    getSiteContent(),
  ]);
  if (!vehicle) return { ok: false, error: GONE_TRUCK };
  const plate = formatPlate(vehicle.plateNumber);
  if (onBoard.length === 0) return { ok: false, error: `Those loads are no longer on ${plate}.` };

  // One email per request, however its load is recorded on the truck.
  const byRequest = new Map<string, { quote: (typeof onBoard)[number]["quoteRequest"]; loadKg: number }>();
  for (const { loadKg, quoteRequest } of onBoard) {
    const load = byRequest.get(quoteRequest.id) ?? { quote: quoteRequest, loadKg: 0 };
    load.loadKg += loadKg;
    byRequest.set(quoteRequest.id, load);
  }
  const loads = (
    await Promise.all([...byRequest.values()].map(async ({ quote, loadKg }) => ({ ...quote, loadKg, to: await quoteRecipients(quote) })))
  ).filter((load) => load.to.length > 0);
  if (loads.length === 0) return { ok: false, error: "None of them has an email address. Send the link on WhatsApp instead." };

  const replyTo = business.alertEmail ?? business.email;
  const sent = await Promise.all(
    loads.map(async (load) => ({
      load,
      outcome: await sendEmail({ to: load.to, replyTo, ...trackingLinkEmail(load, plate, url, business) }),
    })),
  );
  if (sent.every(({ outcome }) => outcome.status === "skipped")) {
    return { ok: false, error: "Email is not set up on this site, so nothing was sent. Send the link on WhatsApp instead." };
  }

  const failed: string[] = [];
  const activities: Prisma.QuoteActivityCreateManyInput[] = [];
  for (const { load, outcome } of sent) {
    if (outcome.status === "skipped") continue;
    const to = load.to.join(", ");
    if (outcome.status === "failed") {
      console.error(`[email] Tracking link to ${to} failed: ${outcome.reason}`);
      failed.push(to);
    }
    activities.push({
      quoteRequestId: load.id,
      authorId: admin.id,
      type: "NOTIFICATION",
      body:
        outcome.status === "sent"
          ? `Tracking link for ${plate} emailed to ${to}: ${url}`
          : `Tracking link for ${plate} could not be emailed to ${to}`,
    });
  }
  await db().quoteActivity.createMany({ data: activities });

  const emailed = activities.length - failed.length;
  if (emailed === 0) return { ok: false, error: "Could not email the link. Try again, or send it on WhatsApp." };
  if (vehicle.trackingUrl !== url || !isTrackingLinkFresh(vehicle.trackingUrlSetAt)) {
    await db().vehicle.updateMany({ where: { id: vehicleId }, data: { trackingUrl: url, trackingUrlSetAt: new Date() } });
  }
  const count = emailed === 1 ? "1 customer" : `${emailed} customers`;
  return {
    ok: true,
    message: `Tracking link emailed to ${count}.${failed.length > 0 ? ` It could not be emailed to ${failed.join(", ")}.` : ""}`,
  };
}

/**
 * Ends a trip: everything on board is delivered and the truck is empty and available again.
 * A request whose whole weight has now been delivered is marked Completed. A dedicated booking
 * has no weight to add up: it is Completed when none of its trucks is still out.
 */
/** A trip that ended: when, so the delivery emails can find exactly the loads it delivered. */
export type TripEnd = { ok: true; message: string; endedAt: Date } | { ok: false; error: string };

export async function endTrip(vehicleId: string): Promise<TripEnd> {
  const admin = await requireAdmin();
  return db().$transaction(async (tx): Promise<TripEnd> => {
    // The requests on board are locked before the truck, the same order as everywhere else.
    const onBoard = await tx.truckAssignment.findMany({
      where: { vehicleId, deliveredAt: null },
      select: { id: true, quoteRequestId: true, loadKg: true },
    });
    const quoteIds = [...new Set(onBoard.map((load) => load.quoteRequestId))].sort();
    for (const quoteId of quoteIds) await lockOrder(tx, quoteId);

    const truck = await lockTruck(tx, vehicleId);
    if (!truck) return { ok: false, error: GONE_TRUCK };
    const plate = formatPlate(truck.plate_number);
    if (truck.status !== "ON_TRIP") return { ok: false, error: `${plate} is not on a trip.` };

    const now = new Date();
    await tx.truckAssignment.updateMany({ where: { id: { in: onBoard.map((load) => load.id) } }, data: { deliveredAt: now } });
    await tx.vehicle.update({ where: { id: vehicleId }, data: { status: "AVAILABLE", tripStartedAt: null } });

    const completed: string[] = [];
    for (const quoteId of quoteIds) {
      const delivered = onBoard.filter((load) => load.quoteRequestId === quoteId).reduce((sum, load) => sum + load.loadKg, 0);
      const [request, stillOnBoard, deliveredTotal] = await Promise.all([
        tx.quoteRequest.findUnique({ where: { id: quoteId }, select: { status: true, quantityKg: true, dedicated: true, reference: true } }),
        tx.truckAssignment.count({ where: { quoteRequestId: quoteId, deliveredAt: null } }),
        tx.truckAssignment.aggregate({ where: { quoteRequestId: quoteId, deliveredAt: { not: null } }, _sum: { loadKg: true } }),
      ]);
      const activities: Prisma.QuoteActivityCreateManyInput[] = [
        {
          quoteRequestId: quoteId,
          authorId: admin.id,
          type: "ASSIGNMENT",
          body: request?.dedicated ? `Delivered by ${plate}` : `${formatKg(delivered)} delivered by ${plate}`,
        },
      ];
      // Weighed: every kilogram has been delivered. Dedicated: no truck of it is still out.
      const weight = request?.quantityKg ?? null;
      const allDelivered = request?.dedicated === true || (weight !== null && (deliveredTotal._sum.loadKg ?? 0) >= weight);
      const done = request?.status === "QUOTED" && stillOnBoard === 0 && allDelivered;
      if (done) {
        await tx.quoteRequest.update({ where: { id: quoteId }, data: { status: "COMPLETED" } });
        activities.push({ quoteRequestId: quoteId, authorId: admin.id, type: "STATUS_CHANGE", body: "Status changed from Quoted to Completed" });
        completed.push(request.reference);
      }
      await tx.quoteActivity.createMany({ data: activities });
    }

    const delivered = onBoard.length === 1 ? "1 load delivered" : `${onBoard.length} loads delivered`;
    return {
      ok: true,
      message: `${plate} is back: ${delivered}.${completed.length > 0 ? ` ${completed.join(", ")} marked Completed.` : ""}`,
      endedAt: now,
    };
  });
}
