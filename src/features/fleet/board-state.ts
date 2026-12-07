import { overKg, type TruckState } from "./capacity";
import { earliestDate } from "./dates";
import { isTrackingLinkFresh } from "./tracking";
import type { FleetBoard, FleetLoad, FleetLoadRequest, FleetTruck, WaitingOrder } from "./types";

// What the board shows the moment something is changed, before the server has answered. Each
// change here mirrors the rule in ./data: a change the server would refuse leaves the board as
// it was, so nothing appears and then vanishes.

/** A change made on the board, shown straight away while the server catches up. */
export type BoardChange =
  /** `kg` is ignored for a dedicated booking, which takes the truck's whole payload. */
  | { kind: "assign"; quoteId: string; truckId: string; kg: number }
  /** Staff ask for a truck. `kg` is ignored for a dedicated booking, as above. */
  | { kind: "request"; quoteId: string; truckId: string; kg: number }
  /** An admin approves an ask: the load goes on its truck. */
  | { kind: "approve"; requestId: string }
  /** An ask declined or withdrawn. */
  | { kind: "drop-request"; requestId: string }
  | { kind: "unassign"; assignmentId: string }
  | { kind: "move"; assignmentId: string; truckId: string }
  | { kind: "status"; truckId: string; status: FleetTruck["status"] }
  /** `trackingUrl`: a live location link saved with the start, or null to remove the saved one. Left out, it stays. */
  | { kind: "start-trip"; truckId: string; trackingUrl?: string | null }
  | { kind: "end-trip"; truckId: string }
  /** A truck removed from the fleet. Refused (no change) while it is on a trip or has loads. */
  | { kind: "delete"; truckId: string };

/** Weight still to place. A dedicated booking has none: it takes whole trucks instead. */
export function remainingKg(order: WaitingOrder): number {
  return order.dedicated || order.quantityKg === null ? 0 : order.quantityKg - order.assignedKg;
}

/** What staff can still ask a truck for: what is left to place, less what is already asked for. */
export function askableKg(order: WaitingOrder): number {
  return order.dedicated ? 0 : remainingKg(order) - order.requestedKg;
}

/**
 * Whether a quoted request belongs in the queue: a weighed one while it has weight left to
 * place, a dedicated booking while it has no truck at all (on board or delivered).
 */
export function isWaiting(order: WaitingOrder): boolean {
  return order.dedicated ? order.truckCount === 0 : remainingKg(order) > 0;
}

/**
 * A quoted request the board can place by its id: one in the queue, or a dedicated booking that
 * already has a truck and is getting another.
 */
export function findOrder(board: Pick<FleetBoard, "waiting" | "dedicatedPlaced">, quoteId: string): WaitingOrder | undefined {
  return board.waiting.find((item) => item.id === quoteId) ?? board.dedicatedPlaced.find((item) => item.id === quoteId);
}

/** Changes how much of an order is waiting for approval. A dedicated booking holds no weight. */
function adjustRequested(waiting: WaitingOrder[], quoteId: string, kg: number): WaitingOrder[] {
  return waiting.map((item) =>
    item.id === quoteId && !item.dedicated ? { ...item, requestedKg: Math.max(0, item.requestedKg + kg) } : item,
  );
}

/** What the placement rules need to know about a truck. */
export function truckState(truck: FleetTruck): TruckState {
  return {
    id: truck.id,
    capacityKg: truck.capacityKg,
    status: truck.status,
    usedKg: truck.usedKg,
  };
}

let pendingIds = 0;

function carries(truck: FleetTruck, quoteId: string): boolean {
  return truck.loads.some((item) => item.quoteId === quoteId);
}

/**
 * Adds a load to a truck. A weighed load merges with the same request's load already on it; a
 * dedicated one never does (callers refuse a second placement on the same truck).
 */
function addLoad(truck: FleetTruck, load: FleetLoad): FleetTruck {
  const existing = load.dedicated ? undefined : truck.loads.find((item) => item.quoteId === load.quoteId);
  const loads = existing
    ? truck.loads.map((item) => (item === existing ? { ...item, loadKg: item.loadKg + load.loadKg } : item))
    : [...truck.loads, load];
  return { ...truck, loads, usedKg: truck.usedKg + load.loadKg };
}

function removeLoad(truck: FleetTruck, assignmentId: string): FleetTruck {
  const load = truck.loads.find((item) => item.assignmentId === assignmentId);
  if (!load) return truck;
  return { ...truck, loads: truck.loads.filter((item) => item !== load), usedKg: truck.usedKg - load.loadKg };
}

/** Keeps the queue in order of each request's first date (undated last), as the server sends it. */
function insertByDate(waiting: WaitingOrder[], order: WaitingOrder): WaitingOrder[] {
  const key = (item: WaitingOrder) => earliestDate(item) ?? "9999-12-31";
  const index = waiting.findIndex((item) => key(item) > key(order));
  return index === -1 ? [...waiting, order] : [...waiting.slice(0, index), order, ...waiting.slice(index)];
}

/**
 * Puts a changed order where it now belongs: in the queue while it waits (keeping its place),
 * with the placed dedicated bookings once it has a truck, and in neither once a weighed
 * request is fully placed.
 */
function fileOrder(board: FleetBoard, order: WaitingOrder): Pick<FleetBoard, "waiting" | "dedicatedPlaced"> {
  const dedicatedPlaced = board.dedicatedPlaced.filter((item) => item.id !== order.id);
  if (isWaiting(order)) {
    const listed = board.waiting.some((item) => item.id === order.id);
    return {
      waiting: listed ? board.waiting.map((item) => (item.id === order.id ? order : item)) : insertByDate(board.waiting, order),
      dedicatedPlaced,
    };
  }
  return {
    waiting: board.waiting.filter((item) => item.id !== order.id),
    dedicatedPlaced: order.dedicated ? [...dedicatedPlaced, order] : dedicatedPlaced,
  };
}

function findLoad(board: FleetBoard, assignmentId: string): { truck: FleetTruck; load: FleetLoad } | null {
  for (const truck of board.trucks) {
    const load = truck.loads.find((item) => item.assignmentId === assignmentId);
    if (load) return { truck, load };
  }
  return null;
}

export function applyChange(board: FleetBoard, change: BoardChange): FleetBoard {
  switch (change.kind) {
    case "assign": {
      const order = findOrder(board, change.quoteId);
      const truck = board.trucks.find((item) => item.id === change.truckId);
      if (!order || !truck) return board;
      const already = carries(truck, order.id);
      // A dedicated booking takes a truck once; a weighed load needs a weight.
      if (order.dedicated ? already : change.kg <= 0) return board;
      const kg = order.dedicated ? truck.capacityKg : change.kg;
      const load: FleetLoad = {
        assignmentId: `pending-${++pendingIds}`,
        visible: true,
        quoteId: order.id,
        reference: order.reference,
        loadKg: kg,
        quantityKg: order.quantityKg,
        dedicated: order.dedicated,
        loadDescription: order.loadDescription,
        material: order.material,
        originCity: order.originCity,
        destinationCity: order.destinationCity,
        pickupDate: order.pickupDate,
        deliveryDate: order.deliveryDate,
        contactName: order.contactName,
        companyName: order.companyName,
        phone: order.phone,
        email: order.email,
        // The server fills in the client's other addresses when the page refreshes.
        emails: order.email ? [order.email] : [],
      };
      return {
        ...board,
        trucks: board.trucks.map((item) => (item === truck ? addLoad(item, load) : item)),
        ...fileOrder(board, {
          ...order,
          assignedKg: order.dedicated ? 0 : order.assignedKg + kg,
          truckCount: order.truckCount + (already ? 0 : 1),
        }),
      };
    }
    case "unassign": {
      const found = findLoad(board, change.assignmentId);
      if (!found) return board;
      const { load } = found;
      const listed = findOrder(board, load.quoteId);
      const order: WaitingOrder = listed
        ? {
            ...listed,
            assignedKg: load.dedicated ? 0 : listed.assignedKg - load.loadKg,
            truckCount: Math.max(0, listed.truckCount - 1),
          }
        : {
            // A weighed request that was fully placed: back in the queue with what came off.
            id: load.quoteId,
            reference: load.reference,
            material: load.material,
            quantityKg: load.quantityKg,
            dedicated: load.dedicated,
            loadDescription: load.loadDescription,
            assignedKg: load.dedicated || load.quantityKg === null ? 0 : load.quantityKg - load.loadKg,
            requestedKg: 0,
            truckCount: board.trucks.filter((truck) => truck.loads.some((item) => item.quoteId === load.quoteId && item !== load)).length,
            originCity: load.originCity,
            destinationCity: load.destinationCity,
            pickupDate: load.pickupDate,
            deliveryDate: load.deliveryDate,
            contactName: load.contactName,
            companyName: load.companyName,
            phone: load.phone,
            email: load.email,
          };
      return {
        ...board,
        trucks: board.trucks.map((truck) => (truck === found.truck ? removeLoad(truck, change.assignmentId) : truck)),
        ...fileOrder(board, order),
      };
    }
    case "move": {
      const found = findLoad(board, change.assignmentId);
      const target = board.trucks.find((item) => item.id === change.truckId);
      if (!found || !target || found.truck === target) return board;
      const { load } = found;
      // A dedicated booking cannot have the same truck twice, and fills whichever truck it moves to.
      if (load.dedicated && carries(target, load.quoteId)) return board;
      const moved: FleetLoad = {
        ...load,
        assignmentId: `pending-${++pendingIds}`,
        loadKg: load.dedicated ? target.capacityKg : load.loadKg,
      };
      return {
        ...board,
        trucks: board.trucks.map((truck) => {
          if (truck === found.truck) return removeLoad(truck, change.assignmentId);
          if (truck === target) return addLoad(truck, moved);
          return truck;
        }),
      };
    }
    case "request": {
      const order = findOrder(board, change.quoteId);
      const truck = board.trucks.find((item) => item.id === change.truckId);
      if (!order || !truck) return board;
      if (order.dedicated) {
        // One ask per truck, and none for a truck the booking already has.
        const asked = board.loadRequests.some((item) => item.status === "PENDING" && item.quoteId === order.id && item.truckId === truck.id);
        if (asked || carries(truck, order.id)) return board;
      } else if (change.kg <= 0) {
        return board;
      }
      const loadKg = order.dedicated ? truck.capacityKg : change.kg;
      const request: FleetLoadRequest = {
        id: `pending-${++pendingIds}`,
        quoteId: order.id,
        reference: order.reference,
        material: order.material,
        loadKg,
        dedicated: order.dedicated,
        truckId: truck.id,
        plateNumber: truck.plateNumber,
        requestedBy: null,
        createdAt: new Date().toISOString(),
        status: "PENDING",
        decidedBy: null,
      };
      return {
        ...board,
        loadRequests: [...board.loadRequests, request],
        waiting: adjustRequested(board.waiting, order.id, loadKg),
      };
    }
    case "approve": {
      const request = board.loadRequests.find((item) => item.id === change.requestId);
      if (!request) return board;
      const freed = { ...board, waiting: adjustRequested(board.waiting, request.quoteId, -request.loadKg) };
      const placed = applyChange(freed, { kind: "assign", quoteId: request.quoteId, truckId: request.truckId, kg: request.loadKg });
      // The load cannot go on: the server leaves the ask waiting, so it stays here too.
      if (placed === freed) return board;
      return { ...placed, loadRequests: placed.loadRequests.filter((item) => item !== request) };
    }
    case "drop-request": {
      const request = board.loadRequests.find((item) => item.id === change.requestId);
      if (!request) return board;
      return {
        ...board,
        loadRequests: board.loadRequests.filter((item) => item !== request),
        waiting: adjustRequested(board.waiting, request.quoteId, -request.loadKg),
      };
    }
    case "status":
      return {
        ...board,
        trucks: board.trucks.map((truck) => (truck.id === change.truckId ? { ...truck, status: change.status } : truck)),
      };
    case "start-trip": {
      const now = new Date().toISOString();
      return {
        ...board,
        trucks: board.trucks.map((truck) => {
          if (truck.id !== change.truckId) return truck;
          const started: FleetTruck = { ...truck, status: "ON_TRIP", tripStartedAt: now };
          if (change.trackingUrl === undefined) return started;
          if (change.trackingUrl === null) return { ...started, trackingUrl: null, trackingUrlSetAt: null };
          // The same link, still working, keeps its age; anything else counts as set now.
          const kept = truck.trackingUrl === change.trackingUrl && isTrackingLinkFresh(truck.trackingUrlSetAt);
          return kept ? started : { ...started, trackingUrl: change.trackingUrl, trackingUrlSetAt: now };
        }),
      };
    }
    case "end-trip": {
      const truck = board.trucks.find((item) => item.id === change.truckId);
      if (!truck) return board;
      const trucks = board.trucks.map((item): FleetTruck =>
        item === truck ? { ...item, status: "AVAILABLE", tripStartedAt: null, loads: [], usedKg: 0 } : item,
      );
      // A dedicated booking is Completed once none of its trucks is still out, and leaves the board.
      const delivered = new Set(truck.loads.filter((load) => load.dedicated).map((load) => load.quoteId));
      return {
        ...board,
        trucks,
        dedicatedPlaced: board.dedicatedPlaced.filter(
          (order) => !delivered.has(order.id) || trucks.some((item) => carries(item, order.id)),
        ),
      };
    }
    case "delete": {
      // The server refuses these; keep the truck so it does not vanish and come back.
      const truck = board.trucks.find((item) => item.id === change.truckId);
      if (!truck || truck.status === "ON_TRIP" || truck.loads.length > 0) return board;
      // Asks for the truck go with it, freeing the weight they held.
      const asks = board.loadRequests.filter((item) => item.truckId === truck.id);
      return {
        ...board,
        trucks: board.trucks.filter((item) => item !== truck),
        loadRequests: board.loadRequests.filter((item) => item.truckId !== truck.id),
        waiting: asks
          .filter((ask) => ask.status === "PENDING")
          .reduce((waiting, ask) => adjustRequested(waiting, ask.quoteId, -ask.loadKg), board.waiting),
      };
    }
  }
}

export type FleetSummary = {
  trucks: number;
  available: number;
  onTrip: number;
  maintenance: number;
  /** Payload of the trucks not in maintenance. */
  capacityKg: number;
  usedKg: number;
  onTripKg: number;
  overweight: number;
  emptyTrucks: number;
  waitingOrders: number;
  /** Weight still to place. Dedicated bookings have none; see `waitingWhole`. */
  waitingKg: number;
  /** Dedicated bookings in the queue: each needs a whole truck. */
  waitingWhole: number;
};

export function summarise(board: FleetBoard): FleetSummary {
  const running = board.trucks.filter((truck) => truck.status !== "MAINTENANCE");
  return {
    trucks: board.trucks.length,
    available: board.trucks.filter((truck) => truck.status === "AVAILABLE").length,
    onTrip: board.trucks.filter((truck) => truck.status === "ON_TRIP").length,
    maintenance: board.trucks.filter((truck) => truck.status === "MAINTENANCE").length,
    capacityKg: running.reduce((sum, truck) => sum + truck.capacityKg, 0),
    usedKg: board.trucks.reduce((sum, truck) => sum + truck.usedKg, 0),
    onTripKg: board.trucks.filter((truck) => truck.status === "ON_TRIP").reduce((sum, truck) => sum + truck.usedKg, 0),
    overweight: board.trucks.filter((truck) => overKg(truck) > 0).length,
    emptyTrucks: board.trucks.filter((truck) => truck.status === "AVAILABLE" && truck.usedKg === 0).length,
    waitingOrders: board.waiting.length,
    waitingKg: board.waiting.reduce((sum, order) => sum + remainingKg(order), 0),
    waitingWhole: board.waiting.filter((order) => order.dedicated).length,
  };
}

export type CapacityGroup = {
  capacityKg: number;
  trucks: FleetTruck[];
};

/** One group per payload the fleet's trucks have, ascending. A new payload makes a new group. */
export function groupTrucks(trucks: FleetTruck[]): CapacityGroup[] {
  const groups = new Map<number, CapacityGroup>();
  for (const truck of trucks) {
    const group = groups.get(truck.capacityKg) ?? { capacityKg: truck.capacityKg, trucks: [] };
    group.trucks.push(truck);
    groups.set(truck.capacityKg, group);
  }
  return [...groups.values()].sort((a, b) => a.capacityKg - b.capacityKg);
}
