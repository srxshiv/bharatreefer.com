import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FLEET } from "@/config/fleet";
import { planTrucks } from "@/lib/truck-plan";
import { createQuoteRequestSchema } from "./schema";

// What is stored for each kind of request. The database is stood in for by the one call made.

const create = vi.fn();
const count = vi.fn();

vi.mock("@/lib/db", () => ({ db: () => ({ quoteRequest: { create, count } }) }));
vi.mock("@/lib/reference", () => ({ generateReference: () => "BR-7K3Q9F" }));

const data = () => import("./data");

const form = {
  originState: "Punjab",
  originCity: "Ludhiana",
  destinationState: "Maharashtra",
  destinationCity: "Mumbai",
  pickupDate: "",
  deliveryDate: "",
  material: "FROZEN",
  quantityKg: "12,500",
  loadDescription: "",
  notes: "",
  contactName: "Asha Verma",
  companyName: "Verma Fresh Foods",
  phone: "98710 94268",
  email: "asha@example.com",
  promoCode: "",
};

const weighed = createQuoteRequestSchema(DEFAULT_FLEET).parse(form);
const plan = planTrucks(weighed.quantityKg, DEFAULT_FLEET)!;
const booking = createQuoteRequestSchema(DEFAULT_FLEET, { dedicated: true }).parse({
  ...form,
  quantityKg: "",
  loadDescription: "32 ft, 14 pallets",
});

const fromWebsite = { ipHash: "hash", userAgent: "Firefox" };
const fromDesk = { ipHash: null, userAgent: null, createdById: "u1" };

/** The row the one `create` call asked for. */
const stored = () => create.mock.calls[0][0].data;

beforeEach(() => {
  create.mockResolvedValue({ id: "q1", reference: "BR-7K3Q9F" });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("createQuoteRequest", () => {
  it("stores a request from the website as New, with its weight and suggested trucks", async () => {
    const { createQuoteRequest } = await data();
    expect(await createQuoteRequest(weighed, plan, fromWebsite)).toEqual({ id: "q1", reference: "BR-7K3Q9F" });

    expect(stored()).toMatchObject({
      reference: "BR-7K3Q9F",
      status: "NEW",
      dedicated: false,
      quantityKg: 12_500,
      loadDescription: null,
      loadType: "FULL_LOAD",
      truckPlan: [{ capacityKg: 16_000, count: 1 }],
      pickupDate: null,
      deliveryDate: null,
      email: "asha@example.com",
      clientId: null,
      viaPortal: false,
      createdById: null,
      ipHash: "hash",
    });
    expect(stored().activities).toBeUndefined();
  });

  it("stores both dates as plain calendar days", async () => {
    const { createQuoteRequest } = await data();
    await createQuoteRequest({ ...weighed, pickupDate: "2026-12-18", deliveryDate: "2026-12-20" }, plan, fromWebsite);

    expect(stored().pickupDate).toEqual(new Date("2026-12-18T00:00:00Z"));
    expect(stored().deliveryDate).toEqual(new Date("2026-12-20T00:00:00Z"));
  });

  it("books a dedicated request at once: Quoted, whole trucks, no weight, no price", async () => {
    const { createQuoteRequest } = await data();
    await createQuoteRequest(booking, null, { ...fromDesk, clientId: "c1", dedicated: true });

    expect(stored()).toMatchObject({
      status: "QUOTED",
      dedicated: true,
      quantityKg: null,
      loadDescription: "32 ft, 14 pallets",
      loadType: "FULL_LOAD",
      truckPlan: [],
      clientId: "c1",
      createdById: "u1",
      viaPortal: false,
    });
    expect(stored().quotedAmount).toBeUndefined();
  });

  it("files a request from the portal under the client who sent it", async () => {
    const { createQuoteRequest } = await data();
    await createQuoteRequest(weighed, plan, { ...fromWebsite, clientId: "c1", viaPortal: true });

    expect(stored()).toMatchObject({ status: "NEW", clientId: "c1", viaPortal: true, dedicated: false });
  });

  it("notes in the timeline when the email address alone decided the client", async () => {
    const { createQuoteRequest } = await data();
    await createQuoteRequest(weighed, plan, { ...fromWebsite, clientId: "c1", clientMatchedByEmail: true });

    expect(stored().clientId).toBe("c1");
    expect(stored().activities).toEqual({
      create: { type: "CLIENT_CHANGE", body: "Filed under a registered client: its email address is one of theirs" },
    });
  });

  it("refuses the mistakes a caller could make, before anything is stored", async () => {
    const { createQuoteRequest } = await data();
    // Dedicated without a client, from outside the team, or from the portal.
    await expect(createQuoteRequest(booking, null, { ...fromDesk, dedicated: true })).rejects.toThrow(/registered client/);
    await expect(createQuoteRequest(booking, null, { ...fromWebsite, clientId: "c1", dedicated: true })).rejects.toThrow(
      /entered by the team/,
    );
    await expect(
      createQuoteRequest(booking, null, { ...fromDesk, clientId: "c1", dedicated: true, viaPortal: true }),
    ).rejects.toThrow(/entered by the team/);
    // A request from the portal that names no client.
    await expect(createQuoteRequest(weighed, plan, { ...fromWebsite, viaPortal: true })).rejects.toThrow(/needs its client/);
    // A request that is not dedicated but arrives without a weight or a plan.
    await expect(createQuoteRequest(booking, null, fromDesk)).rejects.toThrow(/weight and truck plan/);
    await expect(createQuoteRequest(weighed, null, fromDesk)).rejects.toThrow(/weight and truck plan/);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("countPortalRequestsFrom", () => {
  it("counts only what the client sent from the portal since the given time", async () => {
    count.mockResolvedValue(3);
    const { countPortalRequestsFrom } = await data();
    const since = new Date("2026-12-08T06:00:00Z");

    expect(await countPortalRequestsFrom("c1", since)).toBe(3);
    expect(count).toHaveBeenCalledWith({ where: { clientId: "c1", viaPortal: true, createdAt: { gte: since } } });
  });
});
