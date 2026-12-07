import { describe, expect, it } from "vitest";
import { applyChange, askableKg, findOrder, groupTrucks, isWaiting, remainingKg, summarise } from "./board-state";
import type { FleetBoard, FleetLoad, FleetTruck, WaitingOrder } from "./types";

function truck(id: string, capacityKg: number, extra: Partial<FleetTruck> = {}): FleetTruck {
  return {
    id,
    plateNumber: `DL01AA${id.padStart(4, "0")}`,
    capacityKg,
    model: null,
    driverName: null,
    driverPhone: null,
    lengthFt: null,
    tyres: null,
    status: "AVAILABLE",
    tripStartedAt: null,
    trackingUrl: null,
    trackingUrlSetAt: null,
    usedKg: 0,
    loads: [],
    ...extra,
  };
}

function order(id: string, quantityKg: number, extra: Partial<WaitingOrder> = {}): WaitingOrder {
  return {
    id,
    reference: `BR-${id}`,
    material: "FROZEN",
    quantityKg,
    dedicated: false,
    loadDescription: null,
    assignedKg: 0,
    requestedKg: 0,
    truckCount: 0,
    originCity: "Delhi",
    destinationCity: "Mumbai",
    pickupDate: null,
    deliveryDate: null,
    contactName: "Asha",
    companyName: null,
    phone: "+919871094268",
    email: null,
    ...extra,
  };
}

/** A dedicated booking: no weight, whole trucks. */
function dedicated(id: string, extra: Partial<WaitingOrder> = {}): WaitingOrder {
  return { ...order(id, 0), quantityKg: null, dedicated: true, loadDescription: "32 ft, 14 pallets", companyName: "Verma Foods", ...extra };
}

function board(trucks: FleetTruck[], waiting: WaitingOrder[], dedicatedPlaced: WaitingOrder[] = []): FleetBoard {
  return {
    canManage: true,
    loadRequests: [],
    trucks,
    waiting,
    dedicatedPlaced,
    quotedCount: waiting.length + dedicatedPlaced.length,
    today: "2026-10-14",
  };
}

/** A dedicated load already on a truck, as the server sends it. Its assignment id is "a-<quote id>". */
function loadOn(quoteId: string): FleetLoad {
  return {
    assignmentId: `a-${quoteId}`,
    visible: true,
    quoteId,
    reference: `BR-${quoteId}`,
    loadKg: 0,
    quantityKg: null,
    dedicated: true,
    loadDescription: null,
    material: "FROZEN",
    originCity: "Delhi",
    destinationCity: "Mumbai",
    pickupDate: null,
    deliveryDate: null,
    contactName: "Asha",
    companyName: "Verma Foods",
    phone: "+919871094268",
    email: null,
    emails: [],
  };
}

function loadsOf(state: FleetBoard, truckId: string): FleetLoad[] {
  return state.trucks.find((item) => item.id === truckId)!.loads;
}

describe("applyChange", () => {
  it("places exactly the weight chosen, even past the payload", () => {
    const next = applyChange(board([truck("1", 4000)], [order("A", 6000)]), { kind: "assign", quoteId: "A", truckId: "1", kg: 6000 });
    expect(next.trucks[0]).toMatchObject({ usedKg: 6000 });
    expect(next.waiting).toEqual([]);
  });

  it("keeps the rest of a split load waiting", () => {
    const next = applyChange(board([truck("1", 4000)], [order("A", 6000)]), { kind: "assign", quoteId: "A", truckId: "1", kg: 2500 });
    expect(next.waiting).toEqual([expect.objectContaining({ id: "A", assignedKg: 2500 })]);
  });

  it("puts a load back in the queue when it is taken off", () => {
    const placed = applyChange(board([truck("1", 9000)], [order("A", 6000)]), { kind: "assign", quoteId: "A", truckId: "1", kg: 6000 });
    const next = applyChange(placed, { kind: "unassign", assignmentId: placed.trucks[0].loads[0].assignmentId });
    expect(next.trucks[0]).toMatchObject({ usedKg: 0, loads: [] });
    expect(next.waiting).toEqual([expect.objectContaining({ id: "A", assignedKg: 0, quantityKg: 6000 })]);
  });

  it("moves a load to another truck, merging with what that request already has there", () => {
    const start = board([truck("1", 9000), truck("2", 9000)], [order("A", 6000)]);
    const split = applyChange(applyChange(start, { kind: "assign", quoteId: "A", truckId: "1", kg: 4000 }), {
      kind: "assign",
      quoteId: "A",
      truckId: "2",
      kg: 2000,
    });
    const next = applyChange(split, { kind: "move", assignmentId: split.trucks[0].loads[0].assignmentId, truckId: "2" });
    expect(next.trucks.map((item) => item.usedKg)).toEqual([0, 6000]);
    expect(next.trucks[1].loads).toHaveLength(1);
  });

  it("empties the truck when its trip ends", () => {
    const placed = applyChange(board([truck("1", 9000)], [order("A", 6000)]), { kind: "assign", quoteId: "A", truckId: "1", kg: 6000 });
    const onTrip = applyChange(placed, { kind: "start-trip", truckId: "1" });
    expect(onTrip.trucks[0].status).toBe("ON_TRIP");
    const back = applyChange(onTrip, { kind: "end-trip", truckId: "1" });
    expect(back.trucks[0]).toMatchObject({ status: "AVAILABLE", usedKg: 0, loads: [], tripStartedAt: null });
    expect(back.waiting).toEqual([]);
  });

  it("removes an empty truck, dropping its asks", () => {
    const asked = applyChange(board([truck("1", 9000), truck("2", 9000)], [order("A", 6000)]), {
      kind: "request",
      quoteId: "A",
      truckId: "1",
      kg: 4000,
    });
    const next = applyChange(asked, { kind: "delete", truckId: "1" });
    expect(next.trucks.map((item) => item.id)).toEqual(["2"]);
    expect(next.loadRequests).toEqual([]);
    expect(askableKg(next.waiting[0])).toBe(6000);
  });

  it("keeps a truck with loads on board or on a trip", () => {
    const placed = applyChange(board([truck("1", 9000)], [order("A", 6000)]), { kind: "assign", quoteId: "A", truckId: "1", kg: 6000 });
    expect(applyChange(placed, { kind: "delete", truckId: "1" })).toBe(placed);
    const onTrip = board([truck("1", 9000, { status: "ON_TRIP" })], []);
    expect(applyChange(onTrip, { kind: "delete", truckId: "1" })).toBe(onTrip);
  });
});

describe("asking for a truck", () => {
  it("holds the weight asked for until it is decided", () => {
    const asked = applyChange(board([truck("1", 9000)], [order("A", 6000)]), { kind: "request", quoteId: "A", truckId: "1", kg: 4000 });
    expect(asked.loadRequests).toEqual([expect.objectContaining({ quoteId: "A", truckId: "1", loadKg: 4000, status: "PENDING" })]);
    expect(askableKg(asked.waiting[0])).toBe(2000);
    // Nothing is on the truck until an admin approves.
    expect(asked.trucks[0].usedKg).toBe(0);

    const dropped = applyChange(asked, { kind: "drop-request", requestId: asked.loadRequests[0].id });
    expect(dropped.loadRequests).toEqual([]);
    expect(askableKg(dropped.waiting[0])).toBe(6000);
  });

  it("puts the load on the truck when approved", () => {
    const asked = applyChange(board([truck("1", 9000)], [order("A", 6000)]), { kind: "request", quoteId: "A", truckId: "1", kg: 6000 });
    const approved = applyChange(asked, { kind: "approve", requestId: asked.loadRequests[0].id });
    expect(approved.trucks[0]).toMatchObject({ usedKg: 6000 });
    expect(approved.loadRequests).toEqual([]);
    expect(approved.waiting).toEqual([]);
  });
});

describe("dedicated bookings", () => {
  it("takes the whole truck, whatever weight is sent, and leaves the queue", () => {
    const next = applyChange(board([truck("1", 9000)], [dedicated("D")]), { kind: "assign", quoteId: "D", truckId: "1", kg: 1 });
    expect(next.trucks[0]).toMatchObject({ usedKg: 9000 });
    expect(next.trucks[0].loads).toEqual([
      expect.objectContaining({ quoteId: "D", loadKg: 9000, quantityKg: null, dedicated: true, loadDescription: "32 ft, 14 pallets", companyName: "Verma Foods" }),
    ]);
    expect(next.waiting).toEqual([]);
    // Off the queue, but still there to be given another truck.
    expect(next.dedicatedPlaced).toEqual([expect.objectContaining({ id: "D", truckCount: 1, assignedKg: 0 })]);
    expect(findOrder(next, "D")).toBeDefined();
  });

  it("can have several trucks, but each only once", () => {
    const one = applyChange(board([truck("1", 9000), truck("2", 4000)], [dedicated("D")]), { kind: "assign", quoteId: "D", truckId: "1", kg: 0 });
    expect(applyChange(one, { kind: "assign", quoteId: "D", truckId: "1", kg: 0 })).toBe(one);
    const two = applyChange(one, { kind: "assign", quoteId: "D", truckId: "2", kg: 0 });
    expect(two.trucks.map((item) => item.usedKg)).toEqual([9000, 4000]);
    expect(two.dedicatedPlaced).toEqual([expect.objectContaining({ id: "D", truckCount: 2 })]);
  });

  it("counts as the full payload on a truck that already carries something", () => {
    const start = board([truck("1", 9000)], [order("A", 2000), dedicated("D")]);
    const shared = applyChange(applyChange(start, { kind: "assign", quoteId: "A", truckId: "1", kg: 2000 }), { kind: "assign", quoteId: "D", truckId: "1", kg: 0 });
    expect(shared.trucks[0].usedKg).toBe(11000);
    expect(summarise(shared).overweight).toBe(1);
  });

  it("waits again only when its last truck is taken off", () => {
    const start = board([truck("1", 9000), truck("2", 4000)], [dedicated("D", { pickupDate: "2026-10-20" }), order("A", 500, { pickupDate: "2026-10-25" })]);
    const placed = applyChange(applyChange(start, { kind: "assign", quoteId: "D", truckId: "1", kg: 0 }), { kind: "assign", quoteId: "D", truckId: "2", kg: 0 });
    const one = applyChange(placed, { kind: "unassign", assignmentId: loadsOf(placed, "1")[0].assignmentId });
    expect(one.waiting.map((item) => item.id)).toEqual(["A"]);
    expect(one.dedicatedPlaced).toEqual([expect.objectContaining({ id: "D", truckCount: 1 })]);

    const none = applyChange(one, { kind: "unassign", assignmentId: loadsOf(one, "2")[0].assignmentId });
    // Back in the queue, in date order, with nothing "placed".
    expect(none.waiting.map((item) => item.id)).toEqual(["D", "A"]);
    expect(none.waiting[0]).toMatchObject({ truckCount: 0, assignedKg: 0 });
    expect(none.dedicatedPlaced).toEqual([]);
  });

  it("stays out of the queue when its only truck on board comes off but another already delivered", () => {
    // Two trucks so far: one delivered earlier (not on the board), one on board.
    const start = board(
      [truck("1", 9000, { usedKg: 9000, loads: [{ ...loadOn("D"), loadKg: 9000 }] })],
      [],
      [dedicated("D", { truckCount: 2 })],
    );
    const next = applyChange(start, { kind: "unassign", assignmentId: "a-D" });
    expect(next.waiting).toEqual([]);
    expect(next.dedicatedPlaced).toEqual([expect.objectContaining({ id: "D", truckCount: 1 })]);
  });

  it("fills whichever truck it is moved to", () => {
    const placed = applyChange(board([truck("1", 9000), truck("2", 4000)], [dedicated("D")]), { kind: "assign", quoteId: "D", truckId: "1", kg: 0 });
    const moved = applyChange(placed, { kind: "move", assignmentId: loadsOf(placed, "1")[0].assignmentId, truckId: "2" });
    expect(moved.trucks.map((item) => item.usedKg)).toEqual([0, 4000]);
    expect(loadsOf(moved, "2")[0]).toMatchObject({ quoteId: "D", loadKg: 4000, dedicated: true });
    expect(moved.dedicatedPlaced).toEqual([expect.objectContaining({ id: "D", truckCount: 1 })]);
  });

  it("cannot be moved onto a truck it already has", () => {
    const one = applyChange(board([truck("1", 9000), truck("2", 4000)], [dedicated("D")]), { kind: "assign", quoteId: "D", truckId: "1", kg: 0 });
    const two = applyChange(one, { kind: "assign", quoteId: "D", truckId: "2", kg: 0 });
    expect(applyChange(two, { kind: "move", assignmentId: loadsOf(two, "1")[0].assignmentId, truckId: "2" })).toBe(two);
  });

  it("asks for the whole truck, once per truck, without holding any weight", () => {
    const start = board([truck("1", 9000), truck("2", 4000)], [dedicated("D")]);
    const asked = applyChange(start, { kind: "request", quoteId: "D", truckId: "1", kg: 123 });
    expect(asked.loadRequests).toEqual([expect.objectContaining({ quoteId: "D", truckId: "1", loadKg: 9000, dedicated: true, status: "PENDING" })]);
    expect(asked.waiting).toEqual([expect.objectContaining({ id: "D", requestedKg: 0 })]);
    // The same truck again is refused; another truck is fine.
    expect(applyChange(asked, { kind: "request", quoteId: "D", truckId: "1", kg: 0 })).toBe(asked);
    const more = applyChange(asked, { kind: "request", quoteId: "D", truckId: "2", kg: 0 });
    expect(more.loadRequests).toHaveLength(2);

    const approved = applyChange(more, { kind: "approve", requestId: more.loadRequests[0].id });
    expect(approved.trucks[0]).toMatchObject({ usedKg: 9000 });
    expect(approved.loadRequests).toHaveLength(1);
    expect(approved.waiting).toEqual([]);
    // The second ask can still be approved: the booking is found among the placed ones.
    const both = applyChange(approved, { kind: "approve", requestId: approved.loadRequests[0].id });
    expect(both.trucks.map((item) => item.usedKg)).toEqual([9000, 4000]);
    expect(both.loadRequests).toEqual([]);
  });

  it("leaves an ask waiting when the truck already has the booking", () => {
    const asked = applyChange(board([truck("1", 9000)], [dedicated("D")]), { kind: "request", quoteId: "D", truckId: "1", kg: 0 });
    const placed = applyChange(asked, { kind: "assign", quoteId: "D", truckId: "1", kg: 0 });
    expect(applyChange(placed, { kind: "approve", requestId: placed.loadRequests[0].id })).toBe(placed);
  });

  it("is completed, and leaves the board, when its last truck's trip ends", () => {
    const start = board([truck("1", 9000), truck("2", 4000)], [dedicated("D")]);
    const placed = applyChange(applyChange(start, { kind: "assign", quoteId: "D", truckId: "1", kg: 0 }), { kind: "assign", quoteId: "D", truckId: "2", kg: 0 });
    const firstBack = applyChange(applyChange(placed, { kind: "start-trip", truckId: "1" }), { kind: "end-trip", truckId: "1" });
    // Its other truck is still out, so it is not done yet.
    expect(firstBack.dedicatedPlaced.map((item) => item.id)).toEqual(["D"]);
    const allBack = applyChange(applyChange(firstBack, { kind: "start-trip", truckId: "2" }), { kind: "end-trip", truckId: "2" });
    expect(allBack.dedicatedPlaced).toEqual([]);
    expect(allBack.waiting).toEqual([]);
  });

  it("has no weight to place or to ask for", () => {
    const waiting = dedicated("D");
    expect(remainingKg(waiting)).toBe(0);
    expect(askableKg(waiting)).toBe(0);
    expect(isWaiting(waiting)).toBe(true);
    expect(isWaiting({ ...waiting, truckCount: 1 })).toBe(false);
    expect(summarise(board([], [waiting, order("A", 500)]))).toMatchObject({ waitingOrders: 2, waitingKg: 500, waitingWhole: 1 });
  });
});

describe("the queue's order", () => {
  it("goes by each request's first date, pickup or delivery", () => {
    const placed = applyChange(board([truck("1", 9000)], [order("A", 6000, { pickupDate: "2026-10-22", deliveryDate: "2026-10-18" })]), {
      kind: "assign",
      quoteId: "A",
      truckId: "1",
      kg: 6000,
    });
    const queue = {
      ...placed,
      waiting: [order("B", 100, { deliveryDate: "2026-10-16" }), order("C", 100, { pickupDate: "2026-10-20" }), order("E", 100)],
    };
    const next = applyChange(queue, { kind: "unassign", assignmentId: loadsOf(queue, "1")[0].assignmentId });
    expect(next.waiting.map((item) => item.id)).toEqual(["B", "A", "C", "E"]);
  });
});

describe("starting a trip", () => {
  it("keeps the truck's link unless one is given with the start", () => {
    const saved = { trackingUrl: "https://track.example.in/t/OLD", trackingUrlSetAt: new Date().toISOString() };
    const start = board([truck("1", 9000, saved)], []);
    expect(applyChange(start, { kind: "start-trip", truckId: "1" }).trucks[0]).toMatchObject({ status: "ON_TRIP", ...saved });
    // The same link, still working, keeps its age.
    expect(applyChange(start, { kind: "start-trip", truckId: "1", trackingUrl: saved.trackingUrl }).trucks[0]).toMatchObject(saved);
    const changed = applyChange(start, { kind: "start-trip", truckId: "1", trackingUrl: "https://track.example.in/t/NEW" }).trucks[0];
    expect(changed.trackingUrl).toBe("https://track.example.in/t/NEW");
    expect(changed.trackingUrlSetAt).toBe(changed.tripStartedAt);
    expect(applyChange(start, { kind: "start-trip", truckId: "1", trackingUrl: null }).trucks[0]).toMatchObject({ trackingUrl: null, trackingUrlSetAt: null });
  });
});

describe("summarise and groupTrucks", () => {
  it("counts trips, maintenance and overweight trucks", () => {
    const summary = summarise(
      board(
        [
          truck("1", 4000, { usedKg: 5000 }),
          truck("2", 9000, { status: "MAINTENANCE" }),
          truck("3", 9000, { status: "ON_TRIP", usedKg: 3000 }),
        ],
        [order("A", 500)],
      ),
    );
    expect(summary).toMatchObject({ trucks: 3, available: 1, onTrip: 1, maintenance: 1, capacityKg: 13000, usedKg: 8000, onTripKg: 3000, overweight: 1, waitingKg: 500 });
  });

  it("groups trucks by payload, with a group only for payloads a truck has", () => {
    const groups = groupTrucks([truck("1", 9000), truck("2", 3000), truck("3", 9000)]);
    expect(groups.map((group) => [group.capacityKg, group.trucks.map((item) => item.id)])).toEqual([
      [3000, ["2"]],
      [9000, ["1", "3"]],
    ]);
  });
});
