import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FLEET } from "@/config/fleet";
import { DEFAULT_BUSINESS } from "@/config/site";
import type { PortalClient } from "@/features/clients/types";
import type { QuoteRequestInput } from "@/features/quotes/schema";
import type { TruckPlan } from "@/lib/truck-plan";
import type { PortalSubmission } from "./data";

// The portal's one action: what it reads from the form, what it refuses, what it stores and
// which emails it sets off. The session, the database and the mailer are stood in for.

class Redirected extends Error {
  digest = "NEXT_REDIRECT;replace;/client/login;307;";
}

const afterCallbacks: Array<() => unknown> = [];
const getClient = vi.fn<() => Promise<PortalClient | null>>();
const refreshClientData = vi.fn();
const notifyNewQuoteRequest = vi.fn<(id: string, options?: { confirmToCustomer?: boolean }) => Promise<void>>();
const createPortalRequest =
  vi.fn<(input: QuoteRequestInput, plan: TruckPlan, meta: { ipHash: string | null; userAgent: string | null }) => Promise<PortalSubmission>>();

vi.mock("next/server", () => ({ after: (callback: () => unknown) => afterCallbacks.push(callback) }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1", "user-agent": "Firefox" }),
}));
vi.mock("next/navigation", () => ({
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Redirected) throw error;
  },
}));
vi.mock("@/lib/request", () => ({
  clientIp: (headers: Headers) => headers.get("x-forwarded-for")?.split(",")[0] ?? null,
  hashIp: (ip: string) => `hash(${ip})`,
}));
vi.mock("@/features/clients/session", () => ({ getClient, refreshClientData }));
vi.mock("@/features/content/data", () => ({
  getSiteContent: async () => ({ fleet: DEFAULT_FLEET, business: DEFAULT_BUSINESS }),
}));
vi.mock("@/features/quotes/notify", () => ({ notifyNewQuoteRequest }));
vi.mock("./data", () => ({ PORTAL_REQUEST_LIMIT: 20, createPortalRequest }));

const actions = () => import("./actions");

const client: PortalClient = {
  id: "client1",
  companyName: "Verma Fresh Foods",
  contactName: "Asha Verma",
  phone: "+919871094268",
  email: "asha@verma.example",
  emails: ["accounts@verma.example", "asha@verma.example"],
};

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/** The portal's form for a 4 tonne frozen load, as the browser sends it: no promo code, no load details. */
const load = {
  originState: "Punjab",
  originCity: "Ludhiana",
  destinationState: "Maharashtra",
  destinationCity: "Mumbai",
  pickupDate: "",
  deliveryDate: "",
  material: "FROZEN",
  quantityKg: "4,000",
  notes: "",
  contactName: "Asha Verma",
  companyName: "Verma Fresh Foods",
  phone: "98710 94268",
  email: "asha@verma.example",
};

async function runAfter() {
  for (const callback of afterCallbacks.splice(0)) await callback();
}

beforeEach(() => {
  getClient.mockResolvedValue(client);
  createPortalRequest.mockResolvedValue({
    outcome: "created",
    id: "q1",
    reference: "BR-7K3Q9F",
    emails: ["accounts@verma.example", "asha@verma.example"],
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  afterCallbacks.length = 0;
});

describe("submitPortalRequest", () => {
  it("stores the request, shows the confirmation, then sets off the emails", async () => {
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form(load));

    expect(state).toMatchObject({
      status: "success",
      id: "q1",
      repeat: false,
      emails: ["accounts@verma.example", "asha@verma.example"],
      confirmation: { reference: "BR-7K3Q9F", originCity: "Ludhiana", destinationCity: "Mumbai", quantityKg: 4000 },
    });
    const [input, plan, meta] = createPortalRequest.mock.calls[0];
    expect(input).toMatchObject({ quantityKg: 4000, material: "FROZEN", email: "asha@verma.example", phone: "+919871094268" });
    expect(plan.trucks).toEqual([{ capacityKg: 4000, count: 1 }]);
    expect(meta).toEqual({ ipHash: "hash(203.0.113.9)", userAgent: "Firefox" });
    expect(refreshClientData).toHaveBeenCalledOnce();

    // Nothing is emailed until the response is on its way.
    expect(notifyNewQuoteRequest).not.toHaveBeenCalled();
    await runAfter();
    expect(notifyNewQuoteRequest).toHaveBeenCalledExactlyOnceWith("q1");
  });

  it("answers in the form, without a redirect, when the session has run out", async () => {
    getClient.mockResolvedValue(null);
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form(load));
    expect(state).toMatchObject({ status: "error", signedOut: true });
    expect(createPortalRequest).not.toHaveBeenCalled();
    expect(afterCallbacks).toHaveLength(0);
  });

  it("never takes a client id from the form", async () => {
    const { submitPortalRequest } = await actions();
    await submitPortalRequest(form({ ...load, clientId: "someone-else", viaPortal: "false", dedicated: "on" }));
    const [input, , meta] = createPortalRequest.mock.calls[0];
    expect(JSON.stringify([input, meta])).not.toContain("someone-else");
    expect(Object.keys(meta)).toEqual(["ipHash", "userAgent"]);
  });

  it("ignores a promo code and load details, which the portal's form does not have", async () => {
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form({ ...load, promoCode: "PRIYA", loadDescription: "32 ft, 14 pallets" }));
    expect(state.status).toBe("success");
    const [input] = createPortalRequest.mock.calls[0];
    expect(input.promoCode).toBeUndefined();
    expect(input.loadDescription).toBeUndefined();
  });

  it("is never a dedicated booking: the weight is always required", async () => {
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form({ ...load, quantityKg: "", dedicated: "on", loadDescription: "Whole truck" }));
    expect(state).toMatchObject({ status: "error", fieldErrors: { quantityKg: "Enter the weight in kilograms" } });
    expect(createPortalRequest).not.toHaveBeenCalled();
  });

  it("validates like the website's form, and points at every field that is wrong", async () => {
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(
      form({ ...load, originState: "Atlantis", phone: "12345", email: "nope", pickupDate: "2020-01-01", quantityKg: "9999999" }),
    );
    expect(state.status).toBe("error");
    if (state.status !== "error") return;
    expect(Object.keys(state.fieldErrors ?? {}).sort()).toEqual(["email", "originState", "phone", "pickupDate", "quantityKg"]);
    expect(createPortalRequest).not.toHaveBeenCalled();
  });

  it("refuses a delivery date before the pickup date", async () => {
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form({ ...load, pickupDate: "2099-01-10", deliveryDate: "2099-01-09" }));
    expect(state.status).toBe("error");
    if (state.status === "error") expect(Object.keys(state.fieldErrors ?? {})).toContain("deliveryDate");
  });

  it("uses the account's company when the box was left empty", async () => {
    getClient.mockResolvedValue({ ...client, companyName: "V".repeat(120) });
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form({ ...load, companyName: "  " }));
    expect(state.status).toBe("success");
    expect(createPortalRequest.mock.calls[0][0].companyName).toBe("V".repeat(100));
  });

  it("keeps a company typed on the form", async () => {
    const { submitPortalRequest } = await actions();
    await submitPortalRequest(form({ ...load, companyName: "Verma Cold Stores" }));
    expect(createPortalRequest.mock.calls[0][0].companyName).toBe("Verma Cold Stores");
  });

  it("says so, with the number to call, at the hourly limit", async () => {
    createPortalRequest.mockResolvedValue({ outcome: "too-many" });
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form(load));
    expect(state.status).toBe("error");
    if (state.status === "error") expect(state.message).toMatch(/20 requests in the last hour.*98710 94268/);
    expect(afterCallbacks).toHaveLength(0);
    expect(refreshClientData).not.toHaveBeenCalled();
  });

  it("shows the first request again for a double submission, and emails nobody twice", async () => {
    createPortalRequest.mockResolvedValue({ outcome: "already-sent", id: "q1", reference: "BR-7K3Q9F", emails: ["asha@verma.example"] });
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form(load));
    expect(state).toMatchObject({ status: "success", id: "q1", repeat: true, confirmation: { reference: "BR-7K3Q9F" } });
    expect(afterCallbacks).toHaveLength(0);
    expect(notifyNewQuoteRequest).not.toHaveBeenCalled();
  });

  it("tells the client to call when the request cannot be stored", async () => {
    createPortalRequest.mockRejectedValue(new Error("connection lost"));
    const { submitPortalRequest } = await actions();
    const state = await submitPortalRequest(form(load));
    expect(state.status).toBe("error");
    if (state.status === "error") {
      expect(state.message).toMatch(/could not send your request.*98710 94268/);
      expect(state.message).not.toContain("connection lost");
    }
    expect(afterCallbacks).toHaveLength(0);
  });

  it("lets a sign-out in the last moment through as a redirect", async () => {
    createPortalRequest.mockRejectedValue(new Redirected("/client/login"));
    const { submitPortalRequest } = await actions();
    await expect(submitPortalRequest(form(load))).rejects.toBeInstanceOf(Redirected);
  });
});
