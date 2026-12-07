import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_INBOX_FILTERS } from "./filters";
import type { AnyQuoteRequestInput } from "./schema";

// The rules the panel's saves apply to a request: what Quoted needs, what a dedicated booking
// is spared, what a change of date sets off, who may move a request between clients. The
// database is stood in for by a few recorded calls; the session by a team member.

const day = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

type Stored = {
  status: string;
  quotedAmount: number | null;
  pickupDate: Date | null;
  deliveryDate: Date | null;
  dedicated: boolean;
};

const user = { id: "u1", name: "Shiv", email: "shiv@example.com", role: "ADMIN" as "ADMIN" | "STAFF", promoCode: "SHIV" };

const tx = {
  quoteRequest: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  truckAssignment: { updateMany: vi.fn(), deleteMany: vi.fn() },
  loadRequest: { updateMany: vi.fn() },
  client: { findFirst: vi.fn() },
};
const findMany = vi.fn();
const fake = {
  $transaction: async (run: (client: typeof tx) => unknown) => run(tx),
  quoteRequest: { findMany, groupBy: vi.fn(async () => []) },
  adminUser: { findMany: vi.fn(async () => []) },
};

const getClientOption = vi.fn();
const findActiveClientIdByEmail = vi.fn<(email: string) => Promise<string | null>>();
const createQuoteRequest = vi.fn();

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: () => fake }));
vi.mock("@/features/auth/session", () => ({
  ADMIN_DATA_TAG: "admin-data",
  ADMIN_PAGE_CACHE: {},
  requireAdmin: async () => user,
  requireUser: async () => user,
}));
vi.mock("@/features/clients/data", () => ({ getClientOption }));
vi.mock("@/features/clients/recipients", () => ({ findActiveClientIdByEmail }));
vi.mock("./data", () => ({ createQuoteRequest }));

const admin = () => import("./admin");

/** The request the save finds, as stored. */
function saved(request: Partial<Stored> = {}) {
  tx.quoteRequest.findFirst.mockResolvedValue({
    status: "CONTACTED",
    quotedAmount: null,
    pickupDate: null,
    deliveryDate: null,
    dedicated: false,
    ...request,
  });
}

/** What the save wrote to the request, or null when it wrote nothing. */
function written(): { status: string; quotedAmount: number | null; pickupDate: Date | null; deliveryDate: Date | null } | null {
  return tx.quoteRequest.update.mock.calls[0]?.[0].data ?? null;
}

/** The timeline entries the save added. */
function timeline(): Array<{ type: string; body: string }> {
  const changes: Array<{ type: string; body: string }> = tx.quoteRequest.update.mock.calls[0]?.[0].data.activities.create ?? [];
  return changes.map(({ type, body }) => ({ type, body }));
}

/** Whether the truck notice was reset, so the customer is told about their truck again. */
function noticeReset(): boolean {
  return tx.truckAssignment.updateMany.mock.calls.some(([call]) => call.data.noticeSentAt === null);
}

beforeEach(() => {
  user.role = "ADMIN";
  tx.truckAssignment.updateMany.mockResolvedValue({ count: 0 });
  tx.truckAssignment.deleteMany.mockResolvedValue({ count: 0 });
  tx.loadRequest.updateMany.mockResolvedValue({ count: 0 });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("updateQuoteRequest: what Quoted needs", () => {
  it("needs a price and one of the two dates", async () => {
    const { updateQuoteRequest } = await admin();
    saved();
    expect(await updateQuoteRequest("q1", { status: "QUOTED" })).toEqual({ result: "needs-quote", missing: ["price", "date"] });
    expect(await updateQuoteRequest("q1", { status: "QUOTED", quotedAmount: 48_500 })).toEqual({
      result: "needs-quote",
      missing: ["date"],
    });
    expect(await updateQuoteRequest("q1", { status: "QUOTED", deliveryDate: "2026-12-20" })).toEqual({
      result: "needs-quote",
      missing: ["price"],
    });
    expect(written()).toBeNull();
  });

  it("is satisfied by a delivery date alone, as the desk enters it", async () => {
    const { updateQuoteRequest } = await admin();
    saved();
    const outcome = await updateQuoteRequest("q1", { status: "QUOTED", quotedAmount: 48_500, deliveryDate: "2026-12-20" });

    expect(outcome).toEqual({ result: "updated", quoted: true, dedicated: false });
    expect(written()).toMatchObject({ status: "QUOTED", quotedAmount: 48_500, pickupDate: null, deliveryDate: day("2026-12-20") });
    expect(timeline()).toEqual([
      { type: "STATUS_CHANGE", body: "Status changed from Contacted to Quoted" },
      { type: "PRICE_CHANGE", body: "Quote set to ₹48,500" },
      { type: "DELIVERY_CHANGE", body: "Delivery set for 20 Dec 2026" },
    ]);
  });

  it("counts the dates already saved", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ quotedAmount: 48_500, pickupDate: day("2026-12-18") });

    expect(await updateQuoteRequest("q1", { status: "QUOTED" })).toEqual({ result: "updated", quoted: true, dedicated: false });
  });

  it("will not let a quoted request lose its last date or its price", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ status: "QUOTED", quotedAmount: 48_500, deliveryDate: day("2026-12-20") });

    expect(await updateQuoteRequest("q1", { status: "QUOTED", deliveryDate: null })).toEqual({
      result: "needs-quote",
      missing: ["date"],
    });
    expect(await updateQuoteRequest("q1", { status: "QUOTED", quotedAmount: null })).toEqual({
      result: "needs-quote",
      missing: ["price"],
    });
    // Swapping the delivery date for a pickup date keeps one.
    expect(await updateQuoteRequest("q1", { status: "QUOTED", deliveryDate: null, pickupDate: "2026-12-19" })).toMatchObject({
      result: "updated",
      quoted: false,
    });
  });
});

describe("updateQuoteRequest: a dedicated booking", () => {
  it("is booked without a price or a date", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ status: "CONTACTED", dedicated: true });

    expect(await updateQuoteRequest("q1", { status: "QUOTED" })).toEqual({ result: "updated", quoted: true, dedicated: true });
    expect(written()).toMatchObject({ status: "QUOTED", quotedAmount: null, pickupDate: null, deliveryDate: null });
  });

  it("never takes a price, whatever is sent", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ status: "QUOTED", dedicated: true });

    expect(await updateQuoteRequest("q1", { status: "QUOTED", quotedAmount: 48_500 })).toEqual({ result: "unchanged" });
    expect(await updateQuoteRequest("q1", { status: "QUOTED", quotedAmount: 48_500, deliveryDate: "2026-12-20" })).toMatchObject({
      result: "updated",
    });
    expect(written()).toMatchObject({ quotedAmount: null });
    expect(timeline()).toEqual([{ type: "DELIVERY_CHANGE", body: "Delivery set for 20 Dec 2026" }]);
  });
});

describe("updateQuoteRequest: dates", () => {
  it("logs a delivery date set, moved and removed, like the pickup date", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ pickupDate: day("2026-12-18"), deliveryDate: day("2026-12-20") });
    await updateQuoteRequest("q1", { status: "CONTACTED", pickupDate: "2026-12-19", deliveryDate: "2026-12-22" });

    expect(timeline()).toEqual([
      { type: "PICKUP_CHANGE", body: "Pickup moved from 18 Dec 2026 to 19 Dec 2026" },
      { type: "DELIVERY_CHANGE", body: "Delivery moved from 20 Dec 2026 to 22 Dec 2026" },
    ]);

    tx.quoteRequest.update.mockClear();
    await updateQuoteRequest("q1", { status: "CONTACTED", pickupDate: null, deliveryDate: null });
    expect(timeline()).toEqual([
      { type: "PICKUP_CHANGE", body: "Pickup date removed" },
      { type: "DELIVERY_CHANGE", body: "Delivery date removed" },
    ]);
  });

  it("sends the truck notice again after a new delivery date, or a new pickup date", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ status: "QUOTED", quotedAmount: 48_500, pickupDate: day("2026-12-18"), deliveryDate: day("2026-12-20") });

    await updateQuoteRequest("q1", { status: "QUOTED", deliveryDate: "2026-12-21" });
    expect(noticeReset()).toBe(true);
    expect(tx.truckAssignment.updateMany).toHaveBeenCalledWith({
      where: { quoteRequestId: "q1", deliveredAt: null },
      data: { noticeSentAt: null },
    });

    tx.truckAssignment.updateMany.mockClear();
    await updateQuoteRequest("q1", { status: "QUOTED", pickupDate: "2026-12-17" });
    expect(noticeReset()).toBe(true);
  });

  it("leaves the truck notice alone when no date changed", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ status: "QUOTED", quotedAmount: 48_500, deliveryDate: day("2026-12-20") });
    await updateQuoteRequest("q1", { status: "QUOTED", quotedAmount: 52_000, deliveryDate: "2026-12-20" });

    expect(timeline()).toEqual([{ type: "PRICE_CHANGE", body: "Quote changed from ₹48,500 to ₹52,000" }]);
    expect(noticeReset()).toBe(false);
  });

  it("refuses a delivery before the pickup, whichever date was the one changed", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ pickupDate: day("2026-12-18"), deliveryDate: day("2026-12-20") });

    expect(await updateQuoteRequest("q1", { status: "CONTACTED", deliveryDate: "2026-12-17" })).toEqual({
      result: "dates-out-of-order",
    });
    expect(await updateQuoteRequest("q1", { status: "CONTACTED", pickupDate: "2026-12-21" })).toEqual({
      result: "dates-out-of-order",
    });
    expect(written()).toBeNull();
    // The same day is fine.
    expect(await updateQuoteRequest("q1", { status: "CONTACTED", pickupDate: "2026-12-20" })).toMatchObject({ result: "updated" });
  });

  it("keeps what was saved for anything left out", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ quotedAmount: 48_500, pickupDate: day("2026-12-18"), deliveryDate: day("2026-12-20") });
    await updateQuoteRequest("q1", { status: "NEW" });

    expect(written()).toMatchObject({
      status: "NEW",
      quotedAmount: 48_500,
      pickupDate: day("2026-12-18"),
      deliveryDate: day("2026-12-20"),
    });
    expect(timeline()).toEqual([{ type: "STATUS_CHANGE", body: "Status changed from Contacted to New" }]);
  });

  it("has nothing to save when nothing differs", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ deliveryDate: day("2026-12-20") });

    expect(await updateQuoteRequest("q1", { status: "CONTACTED", deliveryDate: "2026-12-20" })).toEqual({ result: "unchanged" });
    expect(written()).toBeNull();
  });
});

describe("updateQuoteRequest: who and what follows", () => {
  it("does not find a request the team member may not see", async () => {
    const { updateQuoteRequest } = await admin();
    user.role = "STAFF";
    tx.quoteRequest.findFirst.mockResolvedValue(null);

    expect(await updateQuoteRequest("q1", { status: "CONTACTED" })).toEqual({ result: "not-found" });
    // Staff only reach requests credited to them or entered by them: the rule is in the query.
    expect(tx.quoteRequest.findFirst.mock.calls[0][0].where).toEqual({
      id: "q1",
      OR: [{ referrerId: "u1" }, { createdById: "u1" }],
    });
  });

  it("takes a booking that is no longer Quoted off its trucks and withdraws its asks", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ status: "QUOTED", dedicated: true });
    tx.truckAssignment.deleteMany.mockResolvedValue({ count: 2 });
    tx.loadRequest.updateMany.mockResolvedValue({ count: 1 });
    const outcome = await updateQuoteRequest("q1", { status: "LOST" });

    expect(outcome).toEqual({ result: "updated", quoted: false, dedicated: true });
    expect(timeline()).toEqual([
      { type: "STATUS_CHANGE", body: "Status changed from Quoted to Lost" },
      { type: "ASSIGNMENT", body: "Taken off its 2 trucks" },
      { type: "ASSIGNMENT", body: "Truck request withdrawn" },
    ]);
  });

  it("delivers the loads of a request marked Completed", async () => {
    const { updateQuoteRequest } = await admin();
    saved({ status: "QUOTED", quotedAmount: 48_500, deliveryDate: day("2026-12-20") });
    tx.truckAssignment.updateMany.mockResolvedValue({ count: 1 });
    await updateQuoteRequest("q1", { status: "COMPLETED" });

    expect(timeline()).toEqual([
      { type: "STATUS_CHANGE", body: "Status changed from Quoted to Completed" },
      { type: "ASSIGNMENT", body: "Delivered; its truck is free" },
    ]);
    expect(noticeReset()).toBe(false);
  });
});

describe("setQuoteClient", () => {
  function linked(request: { clientId: string | null; dedicated?: boolean; company?: string }) {
    tx.quoteRequest.findUnique.mockResolvedValue({
      clientId: request.clientId,
      dedicated: request.dedicated ?? false,
      client: request.clientId ? { companyName: request.company ?? "Verma Fresh Foods" } : null,
    });
  }
  const clientChange = () => tx.quoteRequest.update.mock.calls[0]?.[0].data;

  it("files a request under a client", async () => {
    const { setQuoteClient } = await admin();
    linked({ clientId: null });
    tx.client.findFirst.mockResolvedValue({ companyName: "Verma Fresh Foods" });

    expect(await setQuoteClient("q1", "c1")).toBe("updated");
    expect(clientChange()).toEqual({
      clientId: "c1",
      activities: { create: { authorId: "u1", type: "CLIENT_CHANGE", body: "Filed under client Verma Fresh Foods" } },
    });
    // Only a client that is still switched on can be given a request.
    expect(tx.client.findFirst.mock.calls[0][0].where).toEqual({ id: "c1", disabledAt: null });
  });

  it("moves it to another client, or unlinks it", async () => {
    const { setQuoteClient } = await admin();
    linked({ clientId: "c1" });
    tx.client.findFirst.mockResolvedValue({ companyName: "Kapoor Dairy" });
    expect(await setQuoteClient("q1", "c2")).toBe("updated");
    expect(clientChange().activities.create.body).toBe("Moved from client Verma Fresh Foods to client Kapoor Dairy");

    tx.quoteRequest.update.mockClear();
    expect(await setQuoteClient("q1", null)).toBe("updated");
    expect(clientChange()).toMatchObject({
      clientId: null,
      activities: { create: { type: "CLIENT_CHANGE", body: "No longer filed under client Verma Fresh Foods" } },
    });
  });

  it("moves a dedicated booking to another client but never leaves it without one", async () => {
    const { setQuoteClient } = await admin();
    linked({ clientId: "c1", dedicated: true });
    expect(await setQuoteClient("q1", null)).toBe("dedicated-needs-client");
    expect(tx.quoteRequest.update).not.toHaveBeenCalled();

    tx.client.findFirst.mockResolvedValue({ companyName: "Kapoor Dairy" });
    expect(await setQuoteClient("q1", "c2")).toBe("updated");
  });

  it("refuses a client that is gone or switched off, and has nothing to do for the same client", async () => {
    const { setQuoteClient } = await admin();
    linked({ clientId: null });
    tx.client.findFirst.mockResolvedValue(null);
    expect(await setQuoteClient("q1", "gone")).toBe("no-client");

    linked({ clientId: "c1" });
    expect(await setQuoteClient("q1", "c1")).toBe("unchanged");
    tx.quoteRequest.findUnique.mockResolvedValue(null);
    expect(await setQuoteClient("q1", "c1")).toBe("not-found");
    expect(tx.quoteRequest.update).not.toHaveBeenCalled();
  });
});

describe("createQuoteRequestForCustomer", () => {
  const input = { email: "asha@example.com", contactName: "Asha Verma" } as AnyQuoteRequestInput;
  const plan = { loadType: "FULL_LOAD" as const, trucks: [{ capacityKg: 16_000, count: 1 }], totalCapacityKg: 16_000, fill: 0.78 };
  const client = { id: "c1", companyName: "Verma Fresh Foods", contactName: "Asha Verma", phone: "+919871094268", emails: ["asha@example.com"] };

  beforeEach(() => {
    createQuoteRequest.mockResolvedValue({ id: "q1", reference: "BR-7K3Q9F" });
    findActiveClientIdByEmail.mockResolvedValue(null);
    getClientOption.mockResolvedValue(null);
  });

  it("stores a walk-in's request under the team member who entered it", async () => {
    const { createQuoteRequestForCustomer } = await admin();
    const outcome = await createQuoteRequestForCustomer(input, plan, { referrer: null, clientId: null, dedicated: false });

    expect(outcome).toEqual({
      result: "created",
      id: "q1",
      reference: "BR-7K3Q9F",
      createdBy: { name: "Shiv", role: "ADMIN" },
      client: null,
    });
    expect(createQuoteRequest).toHaveBeenCalledWith(input, plan, {
      ipHash: null,
      userAgent: null,
      createdById: "u1",
      referrer: null,
      clientId: null,
      clientMatchedByEmail: false,
      dedicated: false,
    });
  });

  it("files it under the client chosen, once the client is found to exist", async () => {
    getClientOption.mockResolvedValue(client);
    const { createQuoteRequestForCustomer } = await admin();
    const outcome = await createQuoteRequestForCustomer(input, null, { referrer: null, clientId: "c1", dedicated: true });

    expect(getClientOption).toHaveBeenCalledWith("c1");
    expect(outcome).toMatchObject({ result: "created", client });
    expect(createQuoteRequest.mock.calls[0][2]).toMatchObject({ clientId: "c1", clientMatchedByEmail: false, dedicated: true });
    // The client was chosen: there is no need to look for one by the email address.
    expect(findActiveClientIdByEmail).not.toHaveBeenCalled();
  });

  it("stores nothing for a client that is gone or switched off", async () => {
    const { createQuoteRequestForCustomer } = await admin();
    expect(await createQuoteRequestForCustomer(input, plan, { referrer: null, clientId: "gone", dedicated: false })).toEqual({
      result: "no-client",
    });
    expect(createQuoteRequest).not.toHaveBeenCalled();
  });

  it("never books a dedicated truck without a client, even when the email is a client's", async () => {
    findActiveClientIdByEmail.mockResolvedValue("c1");
    getClientOption.mockResolvedValue(client);
    const { createQuoteRequestForCustomer } = await admin();

    expect(await createQuoteRequestForCustomer(input, null, { referrer: null, clientId: null, dedicated: true })).toEqual({
      result: "no-client",
    });
    expect(createQuoteRequest).not.toHaveBeenCalled();
  });

  it("files a request with a client's email address under that client, and notes why", async () => {
    findActiveClientIdByEmail.mockResolvedValue("c1");
    getClientOption.mockResolvedValue(client);
    const { createQuoteRequestForCustomer } = await admin();
    const outcome = await createQuoteRequestForCustomer(input, plan, { referrer: null, clientId: null, dedicated: false });

    expect(findActiveClientIdByEmail).toHaveBeenCalledWith("asha@example.com");
    expect(outcome).toMatchObject({ result: "created", client });
    expect(createQuoteRequest.mock.calls[0][2]).toMatchObject({ clientId: "c1", clientMatchedByEmail: true });
  });
});

describe("the pickup or delivery date order", () => {
  const dated = [
    { id: "pickup-12th", pickupDate: day("2026-12-12"), deliveryDate: null, createdAt: day("2026-12-01") },
    { id: "delivery-9th", pickupDate: null, deliveryDate: day("2026-12-09"), createdAt: day("2026-12-02") },
    { id: "undated", pickupDate: null, deliveryDate: null, createdAt: day("2026-12-03") },
    { id: "pickup-8th", pickupDate: day("2026-12-08"), deliveryDate: day("2026-12-20"), createdAt: day("2026-12-04") },
  ];
  const full = (id: string) => ({ id, createdById: null, referrerId: null, client: null });

  it("pages through requests by their earliest date, reading in full only the page asked for", async () => {
    findMany
      .mockResolvedValueOnce(dated)
      // The database returns the page in no particular order.
      .mockResolvedValueOnce([full("delivery-9th"), full("pickup-8th")]);
    const { listQuoteRequests } = await admin();
    const { rows } = await listQuoteRequests({ ...DEFAULT_INBOX_FILTERS, sort: "pickup", size: 25, page: 1 });

    expect(rows.map((row) => row.id)).toEqual(["pickup-8th", "delivery-9th"]);
    const [scan, page] = findMany.mock.calls.map(([query]) => query);
    expect(scan.select).toEqual({ id: true, pickupDate: true, deliveryDate: true, createdAt: true });
    // The page is read under the same conditions as the scan, narrowed to its ids in order.
    expect(page.where).toEqual({
      AND: [scan.where, { id: { in: ["pickup-8th", "delivery-9th", "pickup-12th", "undated"] } }],
    });
    expect(page.orderBy).toBeUndefined();
  });

  it("leaves the other orders to the database", async () => {
    findMany.mockResolvedValueOnce([full("a"), full("b")]);
    const { listQuoteRequests } = await admin();
    const { rows } = await listQuoteRequests({ ...DEFAULT_INBOX_FILTERS, sort: "oldest", size: 50, page: 3 });

    expect(rows.map((row) => row.id)).toEqual(["a", "b"]);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0][0]).toMatchObject({ orderBy: [{ createdAt: "asc" }], skip: 100, take: 50 });
  });

  it("shows a request's client by company, and whether it has been switched off", async () => {
    findMany.mockResolvedValueOnce([
      { ...full("a"), clientId: "c1", client: { companyName: "Verma Fresh Foods", disabledAt: null } },
      { ...full("b"), clientId: "c2", client: { companyName: "Kapoor Dairy", disabledAt: day("2026-12-01") } },
      full("c"),
    ]);
    const { listQuoteRequests } = await admin();
    const { rows } = await listQuoteRequests(DEFAULT_INBOX_FILTERS);

    expect(rows.map((row) => row.client)).toEqual([
      { companyName: "Verma Fresh Foods", disabled: false },
      { companyName: "Kapoor Dairy", disabled: true },
      null,
    ]);
  });
});
