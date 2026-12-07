import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FLEET } from "@/config/fleet";
import type { PortalClient } from "@/features/clients/types";
import { createQuoteRequestSchema } from "@/features/quotes/schema";
import { planTrucks } from "@/lib/truck-plan";
import { DEFAULT_PORTAL_FILTERS } from "./filters";

// The portal's reads are its security boundary, so what is checked here is the wording of
// every query: whose rows it asks for, and which columns. The database is stood in for by a
// recorder that answers each call with whatever the test set up.

type Call = { model: string; method: string; args: Record<string, unknown> };

const calls: Call[] = [];
const answers = new Map<string, unknown>();

/** What `db().<model>.<method>()` returns for the rest of the test. */
function answer(key: string, value: unknown) {
  answers.set(key, value);
}

const EMPTY: Record<string, unknown> = { findMany: [], groupBy: [], findFirst: null, findUnique: null, count: 0 };

const fake = new Proxy(
  {},
  {
    get: (_target, model: string) =>
      new Proxy(
        {},
        {
          get: (_inner, method: string) => async (args: Record<string, unknown>) => {
            calls.push({ model, method, args });
            const key = `${model}.${method}`;
            const reply = answers.has(key) ? answers.get(key) : EMPTY[method];
            return typeof reply === "function" ? reply(args) : reply;
          },
        },
      ),
  },
);

const client: PortalClient = {
  id: "client1",
  companyName: "Verma Fresh Foods",
  contactName: "Asha Verma",
  phone: "+919871094268",
  email: "asha@verma.example",
  emails: ["accounts@verma.example", "asha@verma.example"],
};

class Redirected extends Error {}

const requireClient = vi.fn(async (): Promise<PortalClient> => client);
const countPortalRequestsFrom = vi.fn<(clientId: string, since: Date) => Promise<number>>(async () => 0);
const createQuoteRequest = vi.fn<(...args: unknown[]) => Promise<{ id: string; reference: string }>>(async () => ({
  id: "new1",
  reference: "BR-NEW001",
}));

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Redirected(path);
  },
}));
vi.mock("@/lib/db", () => ({ db: () => fake }));
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(),
  recipientList: (to: string[]) => [...new Set(to.map((address) => address.trim().toLowerCase()).filter(Boolean))],
}));
vi.mock("@/features/clients/session", () => ({
  CLIENT_DATA_TAG: "client-data",
  CLIENT_PAGE_CACHE: {},
  requireClient,
}));
// Loaded by the fleet's data module, which is only used here for the shape of a truck row.
vi.mock("@/features/auth/session", () => ({ ADMIN_DATA_TAG: "admin-data", ADMIN_PAGE_CACHE: {}, requireAdmin: vi.fn(), requireUser: vi.fn() }));
vi.mock("@/features/clients/recipients", () => ({ quoteRecipients: vi.fn() }));
vi.mock("@/features/content/data", () => ({ getSiteContent: vi.fn() }));
vi.mock("@/features/quotes/data", () => ({ countPortalRequestsFrom, createQuoteRequest }));

const data = () => import("./data");

const NOW = new Date("2026-12-08T06:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);
const daysAgo = (days: number) => hoursAgo(days * 24);

function request(overrides: Record<string, unknown> = {}) {
  return {
    id: "q1",
    reference: "BR-7K3Q9F",
    status: "QUOTED",
    originCity: "Ludhiana",
    originState: "Punjab",
    destinationCity: "Mumbai",
    destinationState: "Maharashtra",
    material: "FROZEN",
    quantityKg: 4000,
    loadDescription: null,
    dedicated: false,
    pickupDate: new Date("2026-12-09T00:00:00Z"),
    deliveryDate: new Date("2026-12-11T00:00:00Z"),
    quotedAmount: 45_000,
    viaPortal: true,
    createdAt: daysAgo(3),
    notes: "Ice cream, 14 pallets",
    ...overrides,
  };
}

function truckRow(overrides: Record<string, unknown> = {}, vehicle: Record<string, unknown> = {}) {
  return {
    id: "a1",
    quoteRequestId: "q1",
    loadKg: 4000,
    createdAt: daysAgo(1),
    deliveredAt: null,
    vehicleId: "v1",
    vehicle: {
      plateNumber: "HR55AR6518",
      capacityKg: 9000,
      status: "ON_TRIP",
      driverName: "Gurpreet Singh",
      driverPhone: "+919812345678",
      tripStartedAt: hoursAgo(5),
      trackingUrl: "https://maps.app.goo.gl/abc",
      trackingUrlSetAt: daysAgo(2),
      ...vehicle,
    },
    ...overrides,
  };
}

/** Every key used anywhere inside a `select`, however deep. */
function selectedKeys(select: unknown, into = new Set<string>()): Set<string> {
  if (select && typeof select === "object") {
    for (const [key, value] of Object.entries(select)) {
      if (key !== "select") into.add(key);
      selectedKeys(value, into);
    }
  }
  return into;
}

/** The request filter of a call: the `where` itself for requests, its `quoteRequest` for their trucks and timeline. */
function requestScope(call: Call): Record<string, unknown> | undefined {
  const where = call.args.where as Record<string, unknown> | undefined;
  return call.model === "quoteRequest" ? where : (where?.quoteRequest as Record<string, unknown> | undefined);
}

/** Columns that belong to the desk, to the visitor, or to another table's secrets. */
const NEVER_SELECTED = [
  "author",
  "authorId",
  "createdBy",
  "createdById",
  "referrer",
  "referrerId",
  "promoCode",
  "ipHash",
  "userAgent",
  "passwordHash",
  "signupIpHash",
  "loadRequests",
  "noticeSentAt",
  "sessions",
  "tokens",
  "truckPlan",
];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  calls.length = 0;
  answers.clear();
  requireClient.mockImplementation(async () => client);
});

describe("every read is the signed-in client's own", () => {
  const reads = {
    overview: async () => (await data()).getPortalOverview(),
    list: async () => (await data()).listPortalRequests({ status: "QUOTED", q: "mumbai", page: 2 }),
    detail: async () => (await data()).getPortalRequest("q1"),
  };

  for (const [name, read] of Object.entries(reads)) {
    it(`${name}: asks who is signed in before anything else`, async () => {
      requireClient.mockImplementation(async () => {
        throw new Redirected("/client/login");
      });
      await expect(read()).rejects.toBeInstanceOf(Redirected);
      expect(calls).toEqual([]);
    });

    it(`${name}: scopes every query to the client, and leaves spam out`, async () => {
      await read();
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) {
        const scope = requestScope(call);
        expect(scope, `${call.model}.${call.method}`).toMatchObject({ clientId: "client1", status: { not: "SPAM" } });
      }
    });

    it(`${name}: never selects what belongs to the desk`, async () => {
      await read();
      for (const call of calls) {
        const keys = selectedKeys(call.args.select);
        for (const column of NEVER_SELECTED) expect(keys.has(column), `${call.model}.${call.method} selects ${column}`).toBe(false);
        // No call reads whole rows: each one names its columns (or only counts).
        expect(call.args.select ?? call.args._count, `${call.model}.${call.method}`).toBeTruthy();
        expect(call.args.include).toBeUndefined();
      }
    });

    it(`${name}: reads only the timeline entries a client may see`, async () => {
      await read();
      const timelineCalls = calls.filter((call) => call.model === "quoteActivity");
      for (const call of timelineCalls) {
        expect((call.args.where as { OR: unknown }).OR).toEqual([
          { type: { in: ["STATUS_CHANGE", "PRICE_CHANGE", "PICKUP_CHANGE", "DELIVERY_CHANGE"] } },
          { type: "ASSIGNMENT", body: { startsWith: "On the road: " } },
        ]);
      }
      if (name !== "list") expect(timelineCalls.length).toBeGreaterThan(0);
    });
  }

  it("uses the id from the session, whatever else is going on", async () => {
    requireClient.mockImplementation(async () => ({ ...client, id: "client2" }));
    await reads.detail();
    for (const call of calls) expect(requestScope(call)).toMatchObject({ clientId: "client2" });
  });
});

describe("getPortalRequest", () => {
  it("looks the request up by its id and the client's together, in one query", async () => {
    const { getPortalRequest } = await data();
    await getPortalRequest("q1");
    const lookup = calls.find((call) => call.model === "quoteRequest");
    expect(lookup?.method).toBe("findFirst");
    expect(lookup?.args.where).toEqual({ clientId: "client1", status: { not: "SPAM" }, AND: [{ id: "q1" }] });
  });

  it("is null for a request that is not theirs, exactly as for one that does not exist", async () => {
    const { getPortalRequest } = await data();
    // The trucks and timeline of someone else's request can never come back (they are scoped
    // too), but even if they did, nothing is returned without the request itself.
    answer("truckAssignment.findMany", [truckRow()]);
    answer("quoteActivity.findMany", [{ quoteRequestId: "q1", type: "PRICE_CHANGE", body: "Quote set to ₹45,000", createdAt: daysAgo(2) }]);
    expect(await getPortalRequest("q1")).toBeNull();
  });

  it("does not query at all for an id that is not an id", async () => {
    const { getPortalRequest } = await data();
    for (const id of ["", "../etc", "q1' OR 1=1", "x".repeat(65), "q 1"]) expect(await getPortalRequest(id)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("drops a row marked spam even if the database returned one", async () => {
    const { getPortalRequest } = await data();
    answer("quoteRequest.findFirst", request({ status: "SPAM" }));
    expect(await getPortalRequest("q1")).toBeNull();
  });

  it("returns the request with its trucks, tracker and story", async () => {
    const { getPortalRequest } = await data();
    answer("quoteRequest.findFirst", request());
    answer("truckAssignment.findMany", [truckRow()]);
    answer("quoteActivity.findMany", [
      { quoteRequestId: "q1", type: "ASSIGNMENT", body: "On the road: 4,000 kg on HR 55 AR 6518", createdAt: hoursAgo(5) },
      { quoteRequestId: "q1", type: "STATUS_CHANGE", body: "Status changed from Contacted to Quoted", createdAt: daysAgo(2) },
      { quoteRequestId: "q1", type: "PRICE_CHANGE", body: "Quote set to ₹45,000", createdAt: daysAgo(2) },
    ]);

    const detail = await getPortalRequest("q1");
    expect(detail).toMatchObject({
      id: "q1",
      reference: "BR-7K3Q9F",
      status: "QUOTED",
      stage: "road",
      pickupDate: "2026-12-09",
      deliveryDate: "2026-12-11",
      quotedAmount: 45_000,
      notes: "Ice cream, 14 pallets",
      viaPortal: true,
    });
    expect(detail?.trucks).toEqual([
      {
        id: "a1",
        plateNumber: "HR55AR6518",
        capacityKg: 9000,
        loadKg: 4000,
        state: "on-the-road",
        allottedAt: daysAgo(1),
        tripStartedAt: hoursAgo(5),
        deliveredAt: null,
        driverName: "Gurpreet Singh",
        driverPhone: "+919812345678",
        trackingUrl: "https://maps.app.goo.gl/abc",
      },
    ]);
    expect(detail?.tracker.steps.map((step) => step.state)).toEqual(["done", "done", "done", "current", "upcoming"]);
    expect(detail?.timeline.map((event) => event.title)).toEqual([
      "Truck HR 55 AR 6518 is on the road",
      "Truck HR 55 AR 6518 allotted",
      "Booked",
      "Quote: ₹45,000",
      "Request sent from your portal",
    ]);
  });

  it("hands over nothing but the fields a client may see", async () => {
    const { getPortalRequest } = await data();
    // A row with more on it than was asked for: nothing extra may pass through.
    answer(
      "quoteRequest.findFirst",
      request({ promoCode: "PRIYA", referrerId: "u1", createdById: "u2", ipHash: "hash", userAgent: "Firefox", contactName: "Asha", clientId: "client1" }),
    );
    const detail = await getPortalRequest("q1");
    expect(Object.keys(detail ?? {}).sort()).toEqual(
      [
        "createdAt",
        "dedicated",
        "deliveryDate",
        "destinationCity",
        "destinationState",
        "id",
        "loadDescription",
        "material",
        "notes",
        "originCity",
        "originState",
        "pickupDate",
        "quantityKg",
        "quotedAmount",
        "reference",
        "stage",
        "status",
        "timeline",
        "tracker",
        "trucks",
        "viaPortal",
      ].sort(),
    );
  });

  it("gives the tracking link only while the load is on board and the link is fresh", async () => {
    const { getPortalRequest } = await data();
    answer("quoteRequest.findFirst", request());

    answer("truckAssignment.findMany", [truckRow({}, { trackingUrlSetAt: daysAgo(15) })]);
    expect((await getPortalRequest("q1"))?.trucks[0].trackingUrl).toBeNull();

    answer("truckAssignment.findMany", [truckRow({ deliveredAt: hoursAgo(1) })]);
    expect((await getPortalRequest("q1"))?.trucks[0].trackingUrl).toBeNull();

    answer("truckAssignment.findMany", [truckRow({}, { trackingUrl: "javascript:alert(1)" })]);
    expect((await getPortalRequest("q1"))?.trucks[0].trackingUrl).toBeNull();

    answer("truckAssignment.findMany", [truckRow({}, { trackingUrl: null, trackingUrlSetAt: null })]);
    expect((await getPortalRequest("q1"))?.trucks[0].trackingUrl).toBeNull();
  });

  it("keeps the driver's name and number only while the truck carries the load", async () => {
    const { getPortalRequest } = await data();
    answer("quoteRequest.findFirst", request({ status: "COMPLETED" }));
    answer("truckAssignment.findMany", [truckRow({ deliveredAt: hoursAgo(1) })]);
    const [truck] = (await getPortalRequest("q1"))?.trucks ?? [];
    expect(truck).toMatchObject({ state: "delivered", driverName: null, driverPhone: null, tripStartedAt: null, trackingUrl: null });
  });

  it("says a truck is allotted while it has not set off", async () => {
    const { getPortalRequest } = await data();
    answer("quoteRequest.findFirst", request());
    answer("truckAssignment.findMany", [truckRow({}, { status: "AVAILABLE", tripStartedAt: null })]);
    const detail = await getPortalRequest("q1");
    expect(detail?.trucks[0]).toMatchObject({ state: "allotted", tripStartedAt: null, driverName: "Gurpreet Singh" });
    expect(detail?.stage).toBe("truck");
  });
});

describe("listPortalRequests", () => {
  it("narrows by tab and search on top of the client's own requests, newest first", async () => {
    const { listPortalRequests } = await data();
    await listPortalRequests({ status: "QUOTED", q: "mumbai", page: 3 });
    const page = calls.find((call) => call.model === "quoteRequest" && call.method === "findMany");
    const contains = { contains: "mumbai", mode: "insensitive" };
    expect(page?.args).toMatchObject({
      where: {
        clientId: "client1",
        status: { not: "SPAM" },
        AND: [{ OR: [{ reference: contains }, { originCity: contains }, { destinationCity: contains }] }, { status: "QUOTED" }],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: 20,
      take: 10,
    });
  });

  it("counts every tab under the same search, and totals the chosen one", async () => {
    const { listPortalRequests } = await data();
    answer("quoteRequest.groupBy", [
      { status: "NEW", _count: { _all: 2 } },
      { status: "QUOTED", _count: { _all: 13 } },
      { status: "COMPLETED", _count: { _all: 30 } },
    ]);
    const list = await listPortalRequests({ ...DEFAULT_PORTAL_FILTERS, status: "QUOTED" });
    expect(list.counts).toEqual({ ALL: 45, NEW: 2, CONTACTED: 0, QUOTED: 13, COMPLETED: 30, LOST: 0 });
    expect(list.total).toBe(13);
    expect(list.pageCount).toBe(2);
    const grouped = calls.find((call) => call.method === "groupBy");
    expect(grouped?.args.where).toEqual({ clientId: "client1", status: { not: "SPAM" } });
  });

  it("falls back to safe values for filters that are not what the page would send", async () => {
    const { listPortalRequests } = await data();
    await listPortalRequests({ status: "SPAM" as never, q: "x".repeat(300), page: -4 });
    const page = calls.find((call) => call.model === "quoteRequest" && call.method === "findMany");
    expect(page?.args.skip).toBe(0);
    expect(JSON.stringify(page?.args.where)).not.toContain('"status":"SPAM"');
    expect(JSON.stringify(page?.args.where)).toContain(`"contains":"${"x".repeat(100)}"`);
  });

  it("tells a booked request's stage from its trucks", async () => {
    const { listPortalRequests } = await data();
    answer("quoteRequest.findMany", [
      request({ id: "q1" }),
      request({ id: "q2" }),
      request({ id: "q3" }),
      request({ id: "q4", status: "NEW" }),
      request({ id: "q5", status: "SPAM" }),
    ]);
    answer("truckAssignment.findMany", [
      { quoteRequestId: "q1", deliveredAt: null, vehicle: { status: "ON_TRIP" } },
      { quoteRequestId: "q2", deliveredAt: null, vehicle: { status: "AVAILABLE" } },
    ]);
    const { rows } = await listPortalRequests(DEFAULT_PORTAL_FILTERS);
    expect(rows.map((row) => [row.id, row.stage])).toEqual([
      ["q1", "road"],
      ["q2", "truck"],
      ["q3", "booked"],
      ["q4", "received"],
    ]);
    expect(Object.keys(rows[0])).not.toContain("viaPortal");
    expect(Object.keys(rows[0])).not.toContain("notes");
  });
});

describe("getPortalOverview", () => {
  it("is calm and empty for a client with no requests yet", async () => {
    const { getPortalOverview } = await data();
    const overview = await getPortalOverview();
    expect(overview.totals).toEqual({ active: 0, awaitingQuote: 0, booked: 0, delivered: 0, all: 0 });
    expect(overview.active).toEqual([]);
    expect(overview.feed).toEqual([]);
    expect(overview.months).toHaveLength(6);
    expect(overview.greeting).toBe("Good morning");
  });

  it("makes one round trip of at most eight queries", async () => {
    const { getPortalOverview } = await data();
    await getPortalOverview();
    expect(calls.length).toBeLessThanOrEqual(8);
  });

  it("shows the requests under way, the ones nearest to delivery first", async () => {
    const { getPortalOverview, ACTIVE_SHOWN } = await data();
    const open = [
      request({ id: "new", reference: "BR-NEW", status: "NEW", createdAt: hoursAgo(1) }),
      request({ id: "booked", reference: "BR-BOOKED", createdAt: daysAgo(2) }),
      request({ id: "rolling", reference: "BR-ROLLING", createdAt: daysAgo(4) }),
    ];
    answer("quoteRequest.findMany", (args: { take?: number; select?: { reference?: boolean; material?: boolean } }) =>
      args.select?.reference ? open : [],
    );
    answer("quoteRequest.groupBy", [
      { status: "NEW", _count: { _all: 1 } },
      { status: "QUOTED", _count: { _all: 2 } },
      { status: "COMPLETED", _count: { _all: 9 } },
    ]);
    answer("truckAssignment.findMany", (args: { where: { deliveredAt?: unknown } }) =>
      args.where.deliveredAt ? [] : [truckRow({ quoteRequestId: "rolling" })],
    );
    answer("quoteActivity.findMany", (args: { take: number }) =>
      args.take > 100
        ? [
            { quoteRequestId: "rolling", type: "ASSIGNMENT", body: "On the road: 4,000 kg on HR 55 AR 6518", createdAt: hoursAgo(5) },
            { quoteRequestId: "rolling", type: "STATUS_CHANGE", body: "Status changed from Contacted to Quoted", createdAt: daysAgo(3) },
          ]
        : [],
    );

    const overview = await getPortalOverview();
    expect(overview.totals).toEqual({ active: 3, awaitingQuote: 1, booked: 2, delivered: 9, all: 12 });
    expect(overview.active.map((shipment) => [shipment.id, shipment.stage])).toEqual([
      ["rolling", "road"],
      ["booked", "booked"],
      ["new", "received"],
    ]);
    expect(overview.active.length).toBeLessThanOrEqual(ACTIVE_SHOWN);
    const [rolling] = overview.active;
    expect(rolling.trucks[0]).toMatchObject({ plateNumber: "HR55AR6518", state: "on-the-road", trackingUrl: "https://maps.app.goo.gl/abc" });
    expect(rolling.tracker.steps[1].at).toEqual(daysAgo(3));
    expect(rolling.tracker.steps[3].at).toEqual(hoursAgo(5));
    expect(Object.keys(rolling)).not.toContain("timeline");
    expect(Object.keys(rolling)).not.toContain("viaPortal");
  });

  it("builds the feed across requests, newest first, each entry with its request", async () => {
    const { getPortalOverview } = await data();
    const about = (id: string, createdAt: Date) => ({
      id,
      reference: `BR-${id.toUpperCase()}`,
      originCity: "Ludhiana",
      destinationCity: "Mumbai",
      dedicated: false,
      viaPortal: false,
      createdAt,
    });
    answer("quoteRequest.findMany", (args: { select?: { reference?: boolean; status?: boolean } }) =>
      args.select?.reference && !args.select.status ? [about("b", hoursAgo(2)), about("a", daysAgo(9))] : [],
    );
    answer("quoteActivity.findMany", (args: { take: number }) =>
      args.take > 100
        ? []
        : [
            { quoteRequestId: "a", type: "STATUS_CHANGE", body: "Status changed from Quoted to Completed", createdAt: hoursAgo(1), quoteRequest: about("a", daysAgo(9)) },
            { quoteRequestId: "a", type: "PRICE_CHANGE", body: "Quote set to ₹45,000", createdAt: daysAgo(8), quoteRequest: about("a", daysAgo(9)) },
          ],
    );
    answer("truckAssignment.findMany", (args: { where: { deliveredAt?: unknown } }) =>
      args.where.deliveredAt
        ? [{ ...truckRow({ quoteRequestId: "a", createdAt: daysAgo(7), deliveredAt: hoursAgo(1) }), quoteRequest: about("a", daysAgo(9)) }]
        : [],
    );

    const { feed } = await getPortalOverview();
    expect(feed.map((event) => `${event.reference}: ${event.title}`)).toEqual([
      "BR-A: Delivered",
      "BR-A: Delivered by truck HR 55 AR 6518",
      "BR-B: Request received",
      "BR-A: Truck HR 55 AR 6518 allotted",
      "BR-A: Quote: ₹45,000",
      "BR-A: Request received",
    ]);
    expect(feed[0]).toMatchObject({ requestId: "a", originCity: "Ludhiana", destinationCity: "Mumbai" });
  });

  it("keeps the feed short", async () => {
    const { getPortalOverview, FEED_SHOWN } = await data();
    answer("quoteRequest.findMany", (args: { select?: { reference?: boolean; status?: boolean } }) =>
      args.select?.reference && !args.select.status
        ? Array.from({ length: 12 }, (_, index) => ({
            id: `r${index}`,
            reference: `BR-${index}`,
            originCity: "Delhi",
            destinationCity: "Pune",
            dedicated: false,
            viaPortal: true,
            createdAt: hoursAgo(index + 1),
          }))
        : [],
    );
    const { feed } = await getPortalOverview();
    expect(feed).toHaveLength(FEED_SHOWN);
    expect(feed[0].reference).toBe("BR-0");
  });

  it("charts the last six months from the first day of the oldest one", async () => {
    const { getPortalOverview } = await data();
    answer("quoteRequest.findMany", (args: { select?: { material?: boolean; reference?: boolean } }) =>
      args.select?.material && !args.select.reference
        ? [
            { createdAt: daysAgo(1), material: "FROZEN" },
            { createdAt: daysAgo(40), material: "CHILLED" },
          ]
        : [],
    );
    const overview = await getPortalOverview();
    expect(overview.months.map((month) => month.total)).toEqual([0, 0, 0, 1, 0, 1]);
    const charted = calls.find((call) => call.model === "quoteRequest" && call.method === "findMany" && !(call.args.select as { reference?: boolean }).reference);
    expect(charted?.args.where).toEqual({
      clientId: "client1",
      status: { not: "SPAM" },
      // 1 July, midnight in India.
      AND: [{ createdAt: { gte: new Date("2026-06-30T18:30:00Z") } }],
    });
  });
});

describe("getPortalAccount", () => {
  it("reads the client's own row and addresses, and never the team's notes", async () => {
    const { getPortalAccount } = await data();
    answer("client.findUnique", {
      companyName: "Verma Fresh Foods",
      contactName: "Asha Verma",
      phone: "+919871094268",
      gstin: "07AAACV1234A1Z5",
      address: "Plot 4, Azadpur",
      city: "Delhi",
      state: "Delhi",
    });
    answer("clientEmail.findMany", [
      { email: "accounts@verma.example", isPrimary: true },
      { email: "asha@verma.example", isPrimary: false },
    ]);

    const account = await getPortalAccount();
    expect(account).toMatchObject({ companyName: "Verma Fresh Foods", gstin: "07AAACV1234A1Z5", signedInAs: "asha@verma.example" });
    expect(account.emails).toHaveLength(2);

    const [row, addresses] = calls;
    expect(row).toMatchObject({ model: "client", method: "findUnique", args: { where: { id: "client1" } } });
    expect(addresses).toMatchObject({ model: "clientEmail", method: "findMany", args: { where: { clientId: "client1" } } });
    const keys = selectedKeys(row.args.select);
    for (const column of ["notes", "passwordHash", "signupIpHash", "createdBy", "createdById", "disabledAt", "sessions", "tokens"]) {
      expect(keys.has(column), column).toBe(false);
    }
  });

  it("treats a missing account as signed out", async () => {
    const { getPortalAccount } = await data();
    await expect(getPortalAccount()).rejects.toBeInstanceOf(Redirected);
  });
});

describe("createPortalRequest", () => {
  const input = createQuoteRequestSchema(DEFAULT_FLEET).parse({
    originState: "Punjab",
    originCity: "Ludhiana",
    destinationState: "Maharashtra",
    destinationCity: "Mumbai",
    pickupDate: "2026-12-09",
    deliveryDate: "",
    material: "FROZEN",
    quantityKg: "4,000",
    loadDescription: "",
    notes: "",
    contactName: "Asha Verma",
    companyName: "Verma Fresh Foods",
    phone: "98710 94268",
    email: "Asha.Site@verma.example",
    promoCode: "",
  });
  const plan = planTrucks(input.quantityKg, DEFAULT_FLEET)!;
  const meta = { ipHash: "hash", userAgent: "Firefox" };

  it("files the request under the signed-in client, marked as sent from the portal", async () => {
    const { createPortalRequest } = await data();
    const result = await createPortalRequest(input, plan, meta);
    expect(createQuoteRequest).toHaveBeenCalledWith(input, plan, { ipHash: "hash", userAgent: "Firefox", clientId: "client1", viaPortal: true });
    expect(result).toEqual({
      outcome: "created",
      id: "new1",
      reference: "BR-NEW001",
      // Every address on the account, then the one typed on the form.
      emails: ["accounts@verma.example", "asha@verma.example", "asha.site@verma.example"],
    });
  });

  it("stops at twenty an hour, counting this client's portal requests only", async () => {
    const { createPortalRequest, PORTAL_REQUEST_LIMIT } = await data();
    countPortalRequestsFrom.mockResolvedValueOnce(PORTAL_REQUEST_LIMIT);
    expect(await createPortalRequest(input, plan, meta)).toEqual({ outcome: "too-many" });
    expect(createQuoteRequest).not.toHaveBeenCalled();
    expect(countPortalRequestsFrom).toHaveBeenCalledWith("client1", new Date(NOW.getTime() - 3_600_000));

    countPortalRequestsFrom.mockResolvedValueOnce(PORTAL_REQUEST_LIMIT - 1);
    expect((await createPortalRequest(input, plan, meta)).outcome).toBe("created");
  });

  it("stores a request sent twice within moments only once", async () => {
    const { createPortalRequest } = await data();
    answer("quoteRequest.findFirst", { id: "first", reference: "BR-FIRST1" });
    const result = await createPortalRequest(input, plan, meta);
    expect(result).toMatchObject({ outcome: "already-sent", id: "first", reference: "BR-FIRST1" });
    expect(createQuoteRequest).not.toHaveBeenCalled();

    const twin = calls.find((call) => call.method === "findFirst");
    expect(twin?.args.where).toEqual({
      clientId: "client1",
      viaPortal: true,
      createdAt: { gte: new Date(NOW.getTime() - 15_000) },
      originState: "Punjab",
      originCity: "Ludhiana",
      destinationState: "Maharashtra",
      destinationCity: "Mumbai",
      material: "FROZEN",
      quantityKg: 4000,
      pickupDate: new Date("2026-12-09T00:00:00Z"),
      deliveryDate: null,
      notes: null,
    });
  });

  it("does nothing for someone who is not signed in", async () => {
    const { createPortalRequest } = await data();
    requireClient.mockImplementation(async () => {
      throw new Redirected("/client/login");
    });
    await expect(createPortalRequest(input, plan, meta)).rejects.toBeInstanceOf(Redirected);
    expect(calls).toEqual([]);
    expect(createQuoteRequest).not.toHaveBeenCalled();
  });
});
