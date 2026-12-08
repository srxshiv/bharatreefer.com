import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BUSINESS } from "@/config/site";
import type { EmailOutcome, OutgoingEmail } from "@/lib/email";

// The fleet's rules for dedicated bookings, run against a small stand-in for the database: the
// tables as arrays, and just the calls ./data makes on them. What is checked is what ends up
// stored and what the timeline says, not how the queries are worded.

type Vehicle = {
  id: string;
  plateNumber: string;
  capacityKg: number;
  status: "AVAILABLE" | "ON_TRIP" | "MAINTENANCE";
  tripStartedAt: Date | null;
  trackingUrl: string | null;
  trackingUrlSetAt: Date | null;
};
type Quote = {
  id: string;
  reference: string;
  status: string;
  material: string;
  quantityKg: number | null;
  dedicated: boolean;
  contactName: string;
  email: string | null;
  clientId: string | null;
  originCity: string;
  destinationCity: string;
};
type Assignment = { id: string; vehicleId: string; quoteRequestId: string; loadKg: number; deliveredAt: Date | null; createdAt: Date };
type Ask = { id: string; quoteRequestId: string; vehicleId: string; loadKg: number; status: string; requestedById: string | null };
type Activity = { quoteRequestId: string; type: string; body: string };

const store = {
  vehicles: [] as Vehicle[],
  quotes: [] as Quote[],
  assignments: [] as Assignment[],
  asks: [] as Ask[],
  activities: [] as Activity[],
};
let ids = 0;

const quoteOf = (id: string) => store.quotes.find((quote) => quote.id === id);
const onBoard = (row: Assignment) => row.deliveredAt === null && quoteOf(row.quoteRequestId)?.status === "QUOTED";

/** Just enough of a Prisma `where`: equal values, `{ in }` and `{ not: null }`. Relation filters are left to the caller. */
function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (key === "quoteRequest" || key === "OR") return true;
    const value = row[key];
    if (want !== null && typeof want === "object" && !(want instanceof Date)) {
      const filter = want as { in?: unknown[]; not?: unknown };
      if (filter.in) return filter.in.includes(value);
      if ("not" in filter) return value !== filter.not;
    }
    return value === want;
  });
}

function assignmentsWhere(where: Record<string, unknown>): Assignment[] {
  const relation = where.quoteRequest as { status?: string } | undefined;
  return store.assignments.filter((row) => matches(row, where) && (!relation?.status || quoteOf(row.quoteRequestId)?.status === relation.status));
}

/** The three row locks, told apart by the table they read. */
function queryRaw(strings: TemplateStringsArray, id: string) {
  const sql = strings.join("?");
  if (sql.includes("FROM vehicles v")) {
    const vehicle = store.vehicles.find((row) => row.id === id);
    if (!vehicle) return [];
    const loads = store.assignments.filter((row) => row.vehicleId === id && onBoard(row));
    return [
      {
        plate_number: vehicle.plateNumber,
        capacity_kg: vehicle.capacityKg,
        status: vehicle.status,
        used_kg: loads.reduce((sum, row) => sum + row.loadKg, 0),
        loads: loads.length,
      },
    ];
  }
  if (sql.includes("FROM quote_requests q")) {
    const quote = quoteOf(id);
    if (!quote) return [];
    const placed = store.assignments.filter((row) => row.quoteRequestId === id).reduce((sum, row) => sum + row.loadKg, 0);
    return [{ reference: quote.reference, status: quote.status, material: quote.material, quantity_kg: quote.quantityKg, dedicated: quote.dedicated, placed_kg: placed }];
  }
  const ask = store.asks.find((row) => row.id === id);
  return ask
    ? [{ status: ask.status, quote_request_id: ask.quoteRequestId, vehicle_id: ask.vehicleId, load_kg: ask.loadKg, requested_by_id: ask.requestedById }]
    : [];
}

const fake = {
  $queryRaw: queryRaw,
  $transaction: <T>(run: (tx: unknown) => Promise<T>) => run(fake),
  truckAssignment: {
    findFirst: async ({ where }: { where: Record<string, unknown> }) => assignmentsWhere(where)[0] ?? null,
    findUnique: async ({ where }: { where: { id: string } }) => {
      const row = store.assignments.find((item) => item.id === where.id);
      return row ? { ...row, vehicle: { plateNumber: store.vehicles.find((item) => item.id === row.vehicleId)!.plateNumber } } : null;
    },
    findMany: async ({ where }: { where: Record<string, unknown> }) =>
      assignmentsWhere(where).map((row) => ({ ...row, quoteRequest: quoteOf(row.quoteRequestId)! })),
    count: async ({ where }: { where: Record<string, unknown> }) => assignmentsWhere(where).length,
    aggregate: async ({ where }: { where: Record<string, unknown> }) => ({
      _sum: { loadKg: assignmentsWhere(where).reduce((sum, row) => sum + row.loadKg, 0) },
    }),
    create: async ({ data }: { data: Omit<Assignment, "id" | "deliveredAt" | "createdAt"> }) => {
      const row = { id: `a${++ids}`, deliveredAt: null, createdAt: new Date(), ...data };
      store.assignments.push(row);
      return row;
    },
    update: async ({ where, data }: { where: { id: string }; data: { loadKg: { increment: number } } }) => {
      store.assignments.find((row) => row.id === where.id)!.loadKg += data.loadKg.increment;
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Assignment> }) => {
      const rows = assignmentsWhere(where).filter((row) => !(where.quoteRequest as { dedicated?: boolean } | undefined)?.dedicated || quoteOf(row.quoteRequestId)?.dedicated);
      for (const row of rows) Object.assign(row, data);
      return { count: rows.length };
    },
    deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
      const gone = assignmentsWhere(where);
      store.assignments = store.assignments.filter((row) => !gone.includes(row));
      return { count: gone.length };
    },
  },
  quoteActivity: {
    create: async ({ data }: { data: Activity }) => void store.activities.push(data),
    createMany: async ({ data }: { data: Activity[] }) => void store.activities.push(...data),
  },
  quoteRequest: {
    findFirst: async ({ where }: { where: { id: string } }) => quoteOf(where.id) ?? null,
    findUnique: async ({ where }: { where: { id: string } }) => quoteOf(where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Partial<Quote> }) => void Object.assign(quoteOf(where.id)!, data),
  },
  vehicle: {
    findUnique: async ({ where }: { where: { id: string } }) => store.vehicles.find((row) => row.id === where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Partial<Vehicle> }) =>
      void Object.assign(store.vehicles.find((row) => row.id === where.id)!, data),
    updateMany: async ({ where, data }: { where: { id: string }; data: Partial<Vehicle> }) => {
      const rows = store.vehicles.filter((row) => row.id === where.id);
      for (const row of rows) Object.assign(row, data);
      return { count: rows.length };
    },
  },
  loadRequest: {
    aggregate: async ({ where }: { where: Record<string, unknown> }) => ({
      _sum: { loadKg: store.asks.filter((row) => matches(row, where)).reduce((sum, row) => sum + row.loadKg, 0) },
    }),
    findFirst: async ({ where }: { where: Record<string, unknown> }) => store.asks.find((row) => matches(row, where)) ?? null,
    create: async ({ data }: { data: Omit<Ask, "id" | "status"> }) => void store.asks.push({ id: `r${++ids}`, status: "PENDING", ...data }),
    update: async ({ where, data }: { where: { id: string }; data: Partial<Ask> }) => {
      const { status } = data;
      if (status) store.asks.find((row) => row.id === where.id)!.status = status;
    },
  },
  adminUser: { findUnique: async () => ({ name: "Priya" }) },
};

const sendEmail = vi.fn<(email: OutgoingEmail) => Promise<EmailOutcome>>();
const quoteRecipients = vi.fn<(quote: { email: string | null; clientId: string | null }) => Promise<string[]>>();
const user = { id: "u1", name: "Shiv", role: "ADMIN" as "ADMIN" | "STAFF" };

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: () => fake }));
vi.mock("@/lib/email", () => ({ sendEmail, recipientList: (to: string[]) => [...new Set(to)] }));
vi.mock("@/features/clients/recipients", () => ({ quoteRecipients }));
vi.mock("@/features/content/data", () => ({ getSiteContent: async () => ({ business: DEFAULT_BUSINESS }) }));
vi.mock("@/features/auth/session", () => ({
  ADMIN_DATA_TAG: "admin-data",
  ADMIN_PAGE_CACHE: {},
  requireAdmin: async () => user,
  requireUser: async () => user,
}));

function truck(id: string, capacityKg: number, extra: Partial<Vehicle> = {}): Vehicle {
  const row: Vehicle = { id, plateNumber: `HR55AR${id.padStart(4, "0")}`, capacityKg, status: "AVAILABLE", tripStartedAt: null, trackingUrl: null, trackingUrlSetAt: null, ...extra };
  store.vehicles.push(row);
  return row;
}

function quote(id: string, extra: Partial<Quote> = {}): Quote {
  const row: Quote = {
    id,
    reference: `BR-${id}`,
    status: "QUOTED",
    material: "FROZEN",
    quantityKg: 6000,
    dedicated: false,
    contactName: "Asha",
    email: "asha@example.com",
    clientId: null,
    originCity: "Azadpur",
    destinationCity: "Jaipur",
    ...extra,
  };
  store.quotes.push(row);
  return row;
}

const dedicated = (id: string, extra: Partial<Quote> = {}) => quote(id, { quantityKg: null, dedicated: true, clientId: "c1", ...extra });
const bodies = () => store.activities.map((activity) => activity.body);
const loadsOn = (vehicleId: string) => store.assignments.filter((row) => row.vehicleId === vehicleId && row.deliveredAt === null);

async function data() {
  return import("./data");
}

beforeEach(() => {
  store.vehicles = [];
  store.quotes = [];
  store.assignments = [];
  store.asks = [];
  store.activities = [];
  ids = 0;
  user.role = "ADMIN";
  sendEmail.mockResolvedValue({ status: "sent" });
  quoteRecipients.mockImplementation(async (row) => (row.clientId ? ["accounts@verma.in", "asha@verma.in"] : row.email ? [row.email] : []));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  sendEmail.mockReset();
  quoteRecipients.mockReset();
});

describe("placing a dedicated booking", () => {
  it("takes the truck's whole payload, whatever weight the browser sent", async () => {
    truck("1", 9000);
    dedicated("D");
    const { assignLoad } = await data();

    expect(await assignLoad("D", "1", 5)).toEqual({ ok: true, message: "BR-D has the whole of HR 55 AR 0001." });
    expect(loadsOn("1")).toEqual([expect.objectContaining({ quoteRequestId: "D", loadKg: 9000 })]);
    expect(bodies()).toEqual(["Placed on HR 55 AR 0001 (whole truck)"]);
  });

  it("needs no weight at all, while a weighed request does", async () => {
    truck("1", 9000);
    dedicated("D");
    quote("A");
    const { assignLoad } = await data();

    expect((await assignLoad("D", "1", null)).ok).toBe(true);
    expect(await assignLoad("A", "1", null)).toEqual({ ok: false, error: "Enter the weight to load in whole kilograms." });
  });

  it("can have several trucks, but each only once", async () => {
    truck("1", 9000);
    truck("2", 4000);
    dedicated("D");
    const { assignLoad } = await data();

    await assignLoad("D", "1", null);
    expect(await assignLoad("D", "1", null)).toEqual({ ok: false, error: "BR-D already has HR 55 AR 0001." });
    expect((await assignLoad("D", "2", null)).ok).toBe(true);
    expect(store.assignments.map((row) => [row.vehicleId, row.loadKg])).toEqual([
      ["1", 9000],
      ["2", 4000],
    ]);
  });

  it("is allowed on a truck that already carries something, and says so", async () => {
    truck("1", 9000);
    quote("A");
    dedicated("D");
    const { assignLoad } = await data();

    await assignLoad("A", "1", 2000);
    expect(await assignLoad("D", "1", null)).toEqual({ ok: true, message: "BR-D has the whole of HR 55 AR 0001. It already has a load on board." });
  });

  it("is refused on a truck on a trip, and for a request that is not booked", async () => {
    truck("1", 9000, { status: "ON_TRIP" });
    truck("2", 9000);
    dedicated("D");
    dedicated("N", { status: "NEW" });
    const { assignLoad } = await data();

    expect(await assignLoad("D", "1", null)).toEqual({ ok: false, error: "HR 55 AR 0001 is on a trip. End the trip first, or choose another truck." });
    expect((await assignLoad("N", "2", null)).ok).toBe(false);
    expect(store.assignments).toEqual([]);
  });
});

describe("placing a weighed request", () => {
  it("still never places more than it weighs", async () => {
    truck("1", 9000);
    quote("A");
    const { assignLoad } = await data();

    expect((await assignLoad("A", "1", 4000)).ok).toBe(true);
    expect(await assignLoad("A", "1", 2500)).toEqual({ ok: false, error: "Only 2,000 kg of BR-A is left to place." });
    expect(bodies()).toEqual(["Placed 4,000 kg on HR 55 AR 0001"]);
  });
});

describe("asking for a truck for a dedicated booking", () => {
  it("records the truck's payload, and refuses a second ask for the same truck", async () => {
    user.role = "STAFF";
    truck("1", 9000);
    truck("2", 4000);
    dedicated("D");
    const { requestLoad } = await data();

    expect(await requestLoad("D", "1", 77)).toEqual({ ok: true, message: "Asked for HR 55 AR 0001 for BR-D. An admin will approve it." });
    expect(store.asks).toEqual([expect.objectContaining({ quoteRequestId: "D", vehicleId: "1", loadKg: 9000, status: "PENDING" })]);
    expect(await requestLoad("D", "1", null)).toEqual({ ok: false, error: "HR 55 AR 0001 is already asked for BR-D and waiting for approval." });
    // Another truck is fine: there is no weight left to run out of.
    expect((await requestLoad("D", "2", null)).ok).toBe(true);
    expect(bodies()).toEqual([
      "Asked for HR 55 AR 0001 (whole truck), waiting for an admin",
      "Asked for HR 55 AR 0002 (whole truck), waiting for an admin",
    ]);
  });

  it("places the whole truck at its payload now when an admin approves", async () => {
    const vehicle = truck("1", 9000);
    dedicated("D");
    const { requestLoad, approveLoadRequest } = await data();
    await requestLoad("D", "1", null);
    // The payload was corrected after the ask.
    vehicle.capacityKg = 10000;

    expect(await approveLoadRequest(store.asks[0].id)).toEqual({ ok: true, message: "Approved. BR-D has the whole of HR 55 AR 0001." });
    expect(loadsOn("1")).toEqual([expect.objectContaining({ loadKg: 10000 })]);
    expect(store.asks[0].status).toBe("APPROVED");
    expect(bodies().at(-1)).toBe("Placed on HR 55 AR 0001 (whole truck), as Priya asked");
  });

  it("is refused for a truck the booking already has", async () => {
    truck("1", 9000);
    dedicated("D");
    const { assignLoad, requestLoad } = await data();
    await assignLoad("D", "1", null);
    expect(await requestLoad("D", "1", null)).toEqual({ ok: false, error: "BR-D already has HR 55 AR 0001." });
  });
});

describe("moving and removing a dedicated load", () => {
  it("fills the truck it moves to", async () => {
    truck("1", 9000);
    truck("2", 4000);
    dedicated("D");
    const { assignLoad, moveLoad } = await data();
    await assignLoad("D", "1", null);

    expect(await moveLoad(store.assignments[0].id, "2")).toEqual({ ok: true, message: "BR-D moved from HR 55 AR 0001 to HR 55 AR 0002." });
    expect(store.assignments).toEqual([expect.objectContaining({ vehicleId: "2", loadKg: 4000 })]);
    expect(bodies().at(-1)).toBe("Moved from HR 55 AR 0001 to HR 55 AR 0002");
  });

  it("cannot move onto a truck the booking already has", async () => {
    truck("1", 9000);
    truck("2", 4000);
    dedicated("D");
    const { assignLoad, moveLoad } = await data();
    await assignLoad("D", "1", null);
    await assignLoad("D", "2", null);

    expect(await moveLoad(store.assignments[0].id, "2")).toEqual({ ok: false, error: "BR-D already has HR 55 AR 0002." });
    expect(store.assignments).toHaveLength(2);
  });

  it("says whether it waits again or keeps its other trucks", async () => {
    truck("1", 9000);
    truck("2", 4000);
    dedicated("D");
    const { assignLoad, unassignLoad } = await data();
    await assignLoad("D", "1", null);
    await assignLoad("D", "2", null);
    const [first, second] = store.assignments.map((row) => row.id);

    expect(await unassignLoad(first)).toEqual({ ok: true, message: "BR-D taken off HR 55 AR 0001. It keeps its other truck." });
    expect(await unassignLoad(second)).toEqual({ ok: true, message: "BR-D taken off HR 55 AR 0002. It is waiting for a truck again." });
    // A second click finds nothing to take off.
    expect(await unassignLoad(second)).toEqual({ ok: false, error: "That load is no longer on the truck." });
    expect(bodies().slice(-2)).toEqual(["Taken off HR 55 AR 0001", "Taken off HR 55 AR 0002"]);
  });

  it("follows the truck's payload when it is corrected", async () => {
    truck("1", 9000);
    truck("2", 9000);
    dedicated("D");
    quote("A");
    const { assignLoad, updateVehicle } = await data();
    await assignLoad("D", "1", null);
    await assignLoad("A", "2", 3000);

    const input = { plateNumber: "HR55AR0001", capacityKg: 10000, model: null, driverName: null, driverPhone: null, lengthFt: null, tyres: null };
    await updateVehicle("1", input);
    await updateVehicle("2", { ...input, plateNumber: "HR55AR0002" });
    expect(loadsOn("1")[0].loadKg).toBe(10000);
    // A weighed load keeps its weight.
    expect(loadsOn("2")[0].loadKg).toBe(3000);
  });
});

describe("trips", () => {
  it("starts with the link typed with it, and hands back when it began", async () => {
    const vehicle = truck("1", 9000);
    dedicated("D");
    quote("A");
    const { assignLoad, startTrip } = await data();
    await assignLoad("A", "1", 2000);
    await assignLoad("D", "1", null);

    const outcome = await startTrip("1", "https://track.example.in/t/AB12");
    expect(outcome).toMatchObject({ ok: true, message: "HR 55 AR 0001 is on its trip with 2 loads." });
    expect(outcome.ok && outcome.startedAt).toEqual(vehicle.tripStartedAt);
    expect(vehicle).toMatchObject({ status: "ON_TRIP", trackingUrl: "https://track.example.in/t/AB12", trackingUrlSetAt: vehicle.tripStartedAt });
    expect(bodies().slice(-2)).toEqual(["On the road: 2,000 kg on HR 55 AR 0001", "On the road: HR 55 AR 0001 (whole truck)"]);
  });

  it("leaves the truck's link alone unless told, and removes it when the box was emptied", async () => {
    const setAt = new Date(Date.now() - 86_400_000);
    const vehicle = truck("1", 9000, { trackingUrl: "https://track.example.in/t/OLD", trackingUrlSetAt: setAt });
    const other = truck("2", 9000, { trackingUrl: "https://track.example.in/t/OLD", trackingUrlSetAt: setAt });
    dedicated("D");
    const { assignLoad, startTrip } = await data();
    await assignLoad("D", "1", null);
    await assignLoad("D", "2", null);

    await startTrip("1");
    expect(vehicle).toMatchObject({ trackingUrl: "https://track.example.in/t/OLD", trackingUrlSetAt: setAt });
    await startTrip("2", null);
    expect(other).toMatchObject({ status: "ON_TRIP", trackingUrl: null, trackingUrlSetAt: null });
  });

  it("refuses to start an empty truck or one already out", async () => {
    truck("1", 9000);
    truck("2", 9000, { status: "ON_TRIP" });
    const { startTrip } = await data();
    expect(await startTrip("1")).toEqual({ ok: false, error: "Nothing is on HR 55 AR 0001 yet." });
    expect(await startTrip("2")).toEqual({ ok: false, error: "HR 55 AR 0002 is already on a trip." });
  });

  it("completes a dedicated booking only when none of its trucks is still out", async () => {
    truck("1", 9000);
    truck("2", 4000);
    const booking = dedicated("D");
    const { assignLoad, startTrip, endTrip } = await data();
    await assignLoad("D", "1", null);
    await assignLoad("D", "2", null);
    await startTrip("1");
    await startTrip("2");

    expect(await endTrip("1")).toMatchObject({ ok: true, message: "HR 55 AR 0001 is back: 1 load delivered." });
    expect(booking.status).toBe("QUOTED");
    expect(await endTrip("2")).toMatchObject({ ok: true, message: "HR 55 AR 0002 is back: 1 load delivered. BR-D marked Completed." });
    expect(booking.status).toBe("COMPLETED");
    expect(bodies().slice(-3)).toEqual(["Delivered by HR 55 AR 0001", "Delivered by HR 55 AR 0002", "Status changed from Quoted to Completed"]);
  });

  it("completes a weighed request only when its whole weight is delivered", async () => {
    truck("1", 9000);
    const part = quote("A");
    const { assignLoad, startTrip, endTrip } = await data();
    await assignLoad("A", "1", 4000);
    await startTrip("1");
    await endTrip("1");
    expect(part.status).toBe("QUOTED");

    await assignLoad("A", "1", 2000);
    await startTrip("1");
    expect((await endTrip("1")).ok && part.status).toBe("COMPLETED");
    expect(bodies()).toContain("2,000 kg delivered by HR 55 AR 0001");
  });
});

describe("sending the tracking link by hand", () => {
  const url = "https://track.example.in/t/AB12";

  it("emails every address of each request's client in one send, and keeps the link on the truck", async () => {
    const vehicle = truck("1", 9000);
    dedicated("D", { email: null });
    quote("A");
    const { assignLoad, sendTrackingLink } = await data();
    await assignLoad("A", "1", 2000);
    await assignLoad("D", "1", null);

    expect(await sendTrackingLink("1", url, ["A", "D"])).toEqual({ ok: true, message: "Tracking link emailed to 2 customers." });
    expect(sendEmail.mock.calls.map(([email]) => email.to)).toEqual([["asha@example.com"], ["accounts@verma.in", "asha@verma.in"]]);
    expect(sendEmail.mock.calls[1][0].text).toContain("On this truck: The whole truck");
    expect(bodies().slice(-2)).toEqual([
      `Tracking link for HR 55 AR 0001 emailed to asha@example.com: ${url}`,
      `Tracking link for HR 55 AR 0001 emailed to accounts@verma.in, asha@verma.in: ${url}`,
    ]);
    expect(vehicle.trackingUrl).toBe(url);
    expect(vehicle.trackingUrlSetAt).toBeInstanceOf(Date);
  });

  it("says so when nobody chosen can be written to", async () => {
    truck("1", 9000);
    quote("A", { email: null });
    const { assignLoad, sendTrackingLink } = await data();
    await assignLoad("A", "1", 2000);

    expect(await sendTrackingLink("1", url, ["A"])).toEqual({ ok: false, error: "None of them has an email address. Send the link on WhatsApp instead." });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("reports the ones that failed and notes them on the timeline", async () => {
    truck("1", 9000);
    quote("A");
    dedicated("D");
    sendEmail.mockResolvedValueOnce({ status: "sent" }).mockResolvedValueOnce({ status: "failed", reason: "Mailbox does not exist" });
    const { assignLoad, sendTrackingLink } = await data();
    await assignLoad("A", "1", 2000);
    await assignLoad("D", "1", null);

    expect(await sendTrackingLink("1", url, ["A", "D"])).toEqual({
      ok: true,
      message: "Tracking link emailed to 1 customer. It could not be emailed to accounts@verma.in, asha@verma.in.",
    });
    expect(bodies().at(-1)).toBe("Tracking link for HR 55 AR 0001 could not be emailed to accounts@verma.in, asha@verma.in");
  });
});
