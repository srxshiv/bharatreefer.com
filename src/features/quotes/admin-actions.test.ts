import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FLEET } from "@/config/fleet";
import { dateInIndia } from "@/lib/dates";
import type { NewCustomerRequestOutcome, QuoteUpdate, QuoteUpdateOutcome, SetQuoteClientOutcome } from "./admin";

// The actions are the glue between a form and the data functions: what they read from the
// form, what they refuse, and which emails they set off. The data functions themselves (the
// session, the database) are stood in for here.

const afterCallbacks: Array<() => unknown> = [];
const refreshAdminData = vi.fn();
const getSiteContent = vi.fn();
const sendDueTruckNotices = vi.fn<(scope: { quoteId?: string }) => Promise<{ sent: number; failed: number }>>();
const quoteRecipients = vi.fn<(quote: { email: string | null; clientId: string | null }) => Promise<string[]>>();
const findReferrer = vi.fn();
const createQuoteRequestForCustomer = vi.fn<(...args: unknown[]) => Promise<NewCustomerRequestOutcome>>();
const updateQuoteRequest = vi.fn<(id: string, update: QuoteUpdate) => Promise<QuoteUpdateOutcome>>();
const setQuoteClient = vi.fn<(id: string, clientId: string | null) => Promise<SetQuoteClientOutcome>>();
const notifyNewQuoteRequest = vi.fn<(id: string, options?: { confirmToCustomer?: boolean }) => Promise<void>>();
const notifyQuoted = vi.fn<(id: string) => Promise<void>>();

vi.mock("next/server", () => ({ after: (callback: () => unknown) => afterCallbacks.push(callback) }));
vi.mock("@/features/auth/refresh-admin", () => ({ refreshAdminData }));
vi.mock("@/features/content/data", () => ({ getSiteContent }));
vi.mock("@/features/fleet/notices", () => ({ sendDueTruckNotices }));
vi.mock("@/features/clients/recipients", () => ({ quoteRecipients }));
vi.mock("./data", () => ({ findReferrer }));
vi.mock("./notify", () => ({ notifyNewQuoteRequest, notifyQuoted }));
vi.mock("./admin", () => ({
  addQuoteNote: vi.fn(),
  setQuoteReferrer: vi.fn(),
  createQuoteRequestForCustomer,
  updateQuoteRequest,
  setQuoteClient,
}));

const actions = () => import("./admin-actions");

/** Runs what an action left for after the response: the emails. */
async function runAfter() {
  for (const callback of afterCallbacks.splice(0)) await callback();
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

/** The form's fields without one of them: a box left unticked, a picker left alone. */
function without(fields: Record<string, string>, name: string): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter(([field]) => field !== name));
}

/** The desk form for a caller with a 12.5 tonne load, the "email the customer" box ticked. */
const walkIn = {
  originState: "Punjab",
  originCity: "Ludhiana",
  destinationState: "Maharashtra",
  destinationCity: "Mumbai",
  material: "FROZEN",
  quantityKg: "12,500",
  contactName: "Asha Verma",
  companyName: "Verma Fresh Foods",
  phone: "98710 94268",
  email: "asha@example.com",
  emailCustomer: "on",
};

const client = {
  id: "client1",
  companyName: "Verma Fresh Foods",
  contactName: "Asha Verma",
  phone: "+919871094268",
  emails: ["accounts@verma.example", "asha@example.com"],
};

const created = (overrides: Partial<Extract<NewCustomerRequestOutcome, { result: "created" }>> = {}) =>
  ({
    result: "created",
    id: "quote1",
    reference: "BR-7K3Q9F",
    createdBy: { name: "Priya Sharma", role: "STAFF" },
    client: null,
    ...overrides,
  }) satisfies NewCustomerRequestOutcome;

beforeEach(() => {
  getSiteContent.mockResolvedValue({ fleet: DEFAULT_FLEET });
  findReferrer.mockResolvedValue(null);
  quoteRecipients.mockImplementation(async (quote) => (quote.email ? [quote.email] : []));
  createQuoteRequestForCustomer.mockResolvedValue(created());
  notifyNewQuoteRequest.mockResolvedValue();
  notifyQuoted.mockResolvedValue();
  sendDueTruckNotices.mockResolvedValue({ sent: 0, failed: 0 });
});

afterEach(() => {
  afterCallbacks.length = 0;
  vi.clearAllMocks();
});

describe("createRequestForCustomer", () => {
  it("stores a caller's request with its truck plan and confirms to the customer", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form(walkIn));

    expect(result).toEqual({
      status: "success",
      id: "quote1",
      reference: "BR-7K3Q9F",
      contactName: "Asha Verma",
      dedicated: false,
      clientCompany: null,
      emailTo: ["asha@example.com"],
    });
    const [input, plan, options] = createQuoteRequestForCustomer.mock.calls[0];
    expect(input).toMatchObject({ quantityKg: 12_500, email: "asha@example.com" });
    expect(plan).toMatchObject({ loadType: "FULL_LOAD", trucks: [{ capacityKg: 16_000, count: 1 }] });
    expect(options).toEqual({ referrer: null, clientId: null, dedicated: false });
    expect(refreshAdminData).toHaveBeenCalledTimes(1);

    await runAfter();
    expect(notifyNewQuoteRequest.mock.calls).toEqual([["quote1", { confirmToCustomer: true }]]);
    expect(notifyQuoted).not.toHaveBeenCalled();
  });

  it("files it under the client chosen, and says where the email is going", async () => {
    createQuoteRequestForCustomer.mockResolvedValue(created({ client }));
    quoteRecipients.mockResolvedValue(client.emails);
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form({ ...walkIn, clientId: "client1" }));

    expect(createQuoteRequestForCustomer.mock.calls[0][2]).toEqual({ referrer: null, clientId: "client1", dedicated: false });
    expect(quoteRecipients).toHaveBeenCalledWith({ email: "asha@example.com", clientId: "client1" });
    expect(result).toMatchObject({ status: "success", clientCompany: "Verma Fresh Foods", emailTo: client.emails });
  });

  it("leaves the customer out when the box is not ticked", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form(without(walkIn, "emailCustomer")));

    expect(result).toMatchObject({ status: "success", emailTo: [] });
    expect(quoteRecipients).not.toHaveBeenCalled();
    await runAfter();
    // Dispatch is still alerted: that is the notifier's job whatever the box says.
    expect(notifyNewQuoteRequest.mock.calls).toEqual([["quote1", { confirmToCustomer: false }]]);
  });

  it("needs a weight unless the booking is dedicated", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form({ ...walkIn, quantityKg: "" }));

    expect(result).toMatchObject({ status: "error", fieldErrors: { quantityKg: "Enter the weight in kilograms" } });
    expect(createQuoteRequestForCustomer).not.toHaveBeenCalled();
  });

  it("refuses a delivery before the pickup, on the delivery date", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(
      form({ ...walkIn, pickupDate: dateInIndia(5), deliveryDate: dateInIndia(2) }),
    );

    expect(result).toMatchObject({
      status: "error",
      fieldErrors: { deliveryDate: "Delivery date cannot be before the pickup date" },
    });
    expect(createQuoteRequestForCustomer).not.toHaveBeenCalled();
  });

  it("takes the delivery date alone, as the desk form sends it", async () => {
    const { createRequestForCustomer } = await actions();
    await createRequestForCustomer(form({ ...walkIn, deliveryDate: dateInIndia() }));

    expect(createQuoteRequestForCustomer.mock.calls[0][0]).toMatchObject({
      pickupDate: undefined,
      deliveryDate: dateInIndia(),
    });
  });

  it("points out a promo code nobody has", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form({ ...walkIn, promoCode: "NOPE" }));

    expect(findReferrer).toHaveBeenCalledWith("NOPE");
    expect(result).toMatchObject({ status: "error", fieldErrors: { promoCode: expect.stringContaining("do not recognise") } });
    expect(createQuoteRequestForCustomer).not.toHaveBeenCalled();
  });

  it("credits the request to the holder of the promo code", async () => {
    findReferrer.mockResolvedValue({ id: "member1", name: "Priya Sharma", promoCode: "PRIYA" });
    const { createRequestForCustomer } = await actions();
    await createRequestForCustomer(form({ ...walkIn, promoCode: "priya" }));

    expect(createQuoteRequestForCustomer.mock.calls[0][2]).toMatchObject({
      referrer: { id: "member1", promoCode: "PRIYA" },
    });
  });
});

describe("createRequestForCustomer, dedicated", () => {
  const dedicated = {
    ...walkIn,
    quantityKg: "",
    loadDescription: "  32 ft, 14 pallets ",
    clientId: "client1",
    dedicated: "on",
  };

  beforeEach(() => {
    createQuoteRequestForCustomer.mockResolvedValue(created({ client }));
    quoteRecipients.mockResolvedValue(client.emails);
  });

  it("books it for the client with no weight, no plan and no price", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form(dedicated));

    const [input, plan, options] = createQuoteRequestForCustomer.mock.calls[0];
    expect(input).toMatchObject({ quantityKg: undefined, loadDescription: "32 ft, 14 pallets" });
    expect(plan).toBeNull();
    expect(options).toEqual({ referrer: null, clientId: "client1", dedicated: true });
    expect(result).toEqual({
      status: "success",
      id: "quote1",
      reference: "BR-7K3Q9F",
      contactName: "Asha Verma",
      dedicated: true,
      clientCompany: "Verma Fresh Foods",
      emailTo: client.emails,
    });
  });

  it("sends the customer one email, never the quote email as well", async () => {
    const { createRequestForCustomer } = await actions();
    await createRequestForCustomer(form(dedicated));
    await runAfter();

    // The notifier turns this into the booking confirmation for a dedicated request.
    expect(notifyNewQuoteRequest.mock.calls).toEqual([["quote1", { confirmToCustomer: true }]]);
    expect(notifyQuoted).not.toHaveBeenCalled();
    expect(sendDueTruckNotices).not.toHaveBeenCalled();
  });

  it("ignores a weight left in the form from before the switch was flipped", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form({ ...dedicated, quantityKg: "not a weight" }));

    expect(result).toMatchObject({ status: "success", dedicated: true });
    expect(createQuoteRequestForCustomer.mock.calls[0][0]).toMatchObject({ quantityKg: undefined });
  });

  it("asks for the client first", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form({ ...dedicated, clientId: "" }));

    expect(result).toEqual({
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: { clientId: "Choose the client first" },
    });
    expect(createQuoteRequestForCustomer).not.toHaveBeenCalled();
    expect(afterCallbacks).toHaveLength(0);
  });

  it("reports a missing client together with the other mistakes", async () => {
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form({ ...without(dedicated, "clientId"), phone: "12345" }));

    expect(result).toMatchObject({
      status: "error",
      fieldErrors: { clientId: "Choose the client first", phone: "Enter a 10-digit Indian mobile number" },
    });
  });

  it("says so when the client has been switched off or removed since the form was opened", async () => {
    createQuoteRequestForCustomer.mockResolvedValue({ result: "no-client" });
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form(dedicated));

    expect(result).toMatchObject({
      status: "error",
      fieldErrors: { clientId: expect.stringContaining("no longer exists or has been switched off") },
    });
    expect(afterCallbacks).toHaveLength(0);
    expect(refreshAdminData).not.toHaveBeenCalled();
  });

  it("still reports success when it cannot read where the email is going", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    quoteRecipients.mockRejectedValue(new Error("database is down"));
    const { createRequestForCustomer } = await actions();
    const result = await createRequestForCustomer(form(dedicated));

    expect(result).toMatchObject({ status: "success", emailTo: [] });
    await runAfter();
    expect(notifyNewQuoteRequest).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});

describe("saveQuoteUpdate", () => {
  beforeEach(() => {
    updateQuoteRequest.mockResolvedValue({ result: "updated", quoted: false, dedicated: false });
  });

  it("reads the status, the price and both dates", async () => {
    const { saveQuoteUpdate } = await actions();
    const result = await saveQuoteUpdate(
      "quote1",
      form({ status: "CONTACTED", quotedAmount: "₹ 48,500", pickupDate: "2026-12-18", deliveryDate: "2026-12-20" }),
    );

    expect(result).toEqual({ success: "Saved." });
    expect(updateQuoteRequest).toHaveBeenCalledWith("quote1", {
      status: "CONTACTED",
      quotedAmount: 48_500,
      pickupDate: "2026-12-18",
      deliveryDate: "2026-12-20",
    });
  });

  it("clears what is sent empty, and leaves alone what the form did not send", async () => {
    const { saveQuoteUpdate } = await actions();
    await saveQuoteUpdate("quote1", form({ status: "CONTACTED", quotedAmount: "", pickupDate: "", deliveryDate: " " }));
    expect(updateQuoteRequest).toHaveBeenLastCalledWith("quote1", {
      status: "CONTACTED",
      quotedAmount: null,
      pickupDate: null,
      deliveryDate: null,
    });

    // A dedicated booking's form has no price field.
    await saveQuoteUpdate("quote1", form({ status: "QUOTED", deliveryDate: "2026-12-20" }));
    expect(updateQuoteRequest).toHaveBeenLastCalledWith("quote1", {
      status: "QUOTED",
      quotedAmount: undefined,
      pickupDate: undefined,
      deliveryDate: "2026-12-20",
    });
  });

  it("refuses dates and prices it cannot read", async () => {
    const { saveQuoteUpdate } = await actions();
    expect(await saveQuoteUpdate("quote1", form({ status: "NEW", deliveryDate: "20/12/2026" }))).toEqual({
      error: "Enter the delivery date.",
    });
    expect(await saveQuoteUpdate("quote1", form({ status: "NEW", pickupDate: "2026-02-30" }))).toEqual({
      error: "Enter the pickup date.",
    });
    expect(await saveQuoteUpdate("quote1", form({ status: "NEW", quotedAmount: "48.5k" }))).toMatchObject({
      error: expect.stringContaining("whole rupees"),
    });
    expect(await saveQuoteUpdate("quote1", form({ status: "BOOKED" }))).toEqual({ error: "Choose a status." });
    expect(await saveQuoteUpdate("", form({ status: "NEW" }))).toEqual({ error: "This request no longer exists." });
    expect(updateQuoteRequest).not.toHaveBeenCalled();
  });

  it("names what a request still needs before it can be Quoted", async () => {
    const { saveQuoteUpdate } = await actions();
    updateQuoteRequest.mockResolvedValue({ result: "needs-quote", missing: ["price", "date"] });
    expect(await saveQuoteUpdate("quote1", form({ status: "QUOTED" }))).toEqual({
      error: "Quoted means booked: enter the quote and set a pickup or delivery date first.",
    });
    updateQuoteRequest.mockResolvedValue({ result: "needs-quote", missing: ["date"] });
    expect(await saveQuoteUpdate("quote1", form({ status: "QUOTED" }))).toEqual({
      error: "Quoted means booked: set a pickup or delivery date first.",
    });
    expect(afterCallbacks).toHaveLength(0);
  });

  it("says when the dates are the wrong way round", async () => {
    updateQuoteRequest.mockResolvedValue({ result: "dates-out-of-order" });
    const { saveQuoteUpdate } = await actions();
    expect(
      await saveQuoteUpdate("quote1", form({ status: "NEW", pickupDate: "2026-12-20", deliveryDate: "2026-12-18" })),
    ).toEqual({ error: "Delivery date cannot be before the pickup date." });
    expect(refreshAdminData).not.toHaveBeenCalled();
  });

  it("emails the quote when the request has just become Quoted, then announces any truck that is due", async () => {
    updateQuoteRequest.mockResolvedValue({ result: "updated", quoted: true, dedicated: false });
    const { saveQuoteUpdate } = await actions();
    const result = await saveQuoteUpdate("quote1", form({ status: "QUOTED", quotedAmount: "48500", deliveryDate: "2026-12-20" }));

    expect(result).toEqual({ success: "Saved. The quote is emailed to the customer." });
    await runAfter();
    expect(notifyQuoted.mock.calls).toEqual([["quote1"]]);
    expect(sendDueTruckNotices.mock.calls).toEqual([[{ quoteId: "quote1" }]]);
  });

  it("calls it the booking confirmation for a dedicated booking", async () => {
    updateQuoteRequest.mockResolvedValue({ result: "updated", quoted: true, dedicated: true });
    const { saveQuoteUpdate } = await actions();
    expect(await saveQuoteUpdate("quote1", form({ status: "QUOTED" }))).toEqual({
      success: "Saved. The booking confirmation is emailed to the customer.",
    });
  });

  it("checks for a due truck notice after any other change, such as a new date", async () => {
    const { saveQuoteUpdate } = await actions();
    await saveQuoteUpdate("quote1", form({ status: "QUOTED", deliveryDate: dateInIndia() }));
    await runAfter();

    expect(notifyQuoted).not.toHaveBeenCalled();
    expect(sendDueTruckNotices.mock.calls).toEqual([[{ quoteId: "quote1" }]]);
  });
});

describe("moveQuoteStage", () => {
  beforeEach(() => {
    updateQuoteRequest.mockResolvedValue({ result: "updated", quoted: true, dedicated: false });
  });

  it("sets the price and the delivery date in the same step", async () => {
    const { moveQuoteStage } = await actions();
    const result = await moveQuoteStage("quote1", "QUOTED", 48_500, undefined, "2026-12-20");

    expect(result).toEqual({ success: "Saved. The quote is emailed to the customer." });
    expect(updateQuoteRequest).toHaveBeenCalledWith("quote1", {
      status: "QUOTED",
      quotedAmount: 48_500,
      pickupDate: undefined,
      deliveryDate: "2026-12-20",
    });
  });

  it("leaves the saved dates alone when a date input was not touched", async () => {
    const { moveQuoteStage } = await actions();
    await moveQuoteStage("quote1", "QUOTED", 48_500, "", "");

    expect(updateQuoteRequest).toHaveBeenCalledWith("quote1", {
      status: "QUOTED",
      quotedAmount: 48_500,
      pickupDate: undefined,
      deliveryDate: undefined,
    });
  });

  it("moves a stage on its own, as a drag between columns does", async () => {
    updateQuoteRequest.mockResolvedValue({ result: "unchanged" });
    const { moveQuoteStage } = await actions();

    expect(await moveQuoteStage("quote1", "CONTACTED")).toEqual({ success: "Saved." });
    expect(updateQuoteRequest).toHaveBeenCalledWith("quote1", {
      status: "CONTACTED",
      quotedAmount: undefined,
      pickupDate: undefined,
      deliveryDate: undefined,
    });
  });

  it("refuses anything that is not a stage, a sensible price or a calendar date", async () => {
    const { moveQuoteStage } = await actions();
    expect(await moveQuoteStage("quote1", "BOOKED")).toEqual({ error: "Choose a status." });
    expect(await moveQuoteStage("quote1", "QUOTED", 0)).toMatchObject({ error: expect.stringContaining("Enter a quote between") });
    expect(await moveQuoteStage("quote1", "QUOTED", 48_500.5)).toMatchObject({ error: expect.stringContaining("Enter a quote between") });
    expect(await moveQuoteStage("quote1", "QUOTED", 48_500, "next week")).toEqual({ error: "Enter the pickup date." });
    expect(await moveQuoteStage("quote1", "QUOTED", 48_500, undefined, "2026-13-01")).toEqual({
      error: "Enter the delivery date.",
    });
    expect(await moveQuoteStage("x".repeat(65), "QUOTED")).toEqual({ error: "This request no longer exists." });
    expect(updateQuoteRequest).not.toHaveBeenCalled();
  });
});

describe("bulkMoveQuoteStage", () => {
  it("moves what it can and counts what still needs a quote and a date", async () => {
    updateQuoteRequest
      .mockResolvedValueOnce({ result: "updated", quoted: true, dedicated: true })
      .mockResolvedValueOnce({ result: "needs-quote", missing: ["date"] })
      .mockResolvedValueOnce({ result: "updated", quoted: true, dedicated: false });
    const { bulkMoveQuoteStage } = await actions();
    const result = await bulkMoveQuoteStage(["a", "b", "c"], "QUOTED");

    expect(result).toEqual({ success: "2 requests moved. 1 needs a quote and a pickup or delivery date first." });
    await runAfter();
    expect(notifyQuoted.mock.calls).toEqual([["a"], ["c"]]);
  });

  it("says so when nothing could move", async () => {
    updateQuoteRequest.mockResolvedValue({ result: "needs-quote", missing: ["price", "date"] });
    const { bulkMoveQuoteStage } = await actions();

    expect(await bulkMoveQuoteStage(["a", "b"], "QUOTED")).toEqual({
      error: "Nothing moved. 2 need a quote and a pickup or delivery date first.",
    });
    expect(refreshAdminData).not.toHaveBeenCalled();
  });
});

describe("saveQuoteClient", () => {
  it("files the request under the client chosen", async () => {
    setQuoteClient.mockResolvedValue("updated");
    const { saveQuoteClient } = await actions();
    const result = await saveQuoteClient("quote1", form({ clientId: "client1" }));

    expect(setQuoteClient).toHaveBeenCalledWith("quote1", "client1");
    expect(result.success).toContain("all their addresses");
    expect(refreshAdminData).toHaveBeenCalledTimes(1);
  });

  it("unlinks it when no client is chosen", async () => {
    setQuoteClient.mockResolvedValue("updated");
    const { saveQuoteClient } = await actions();
    const result = await saveQuoteClient("quote1", form({ clientId: "" }));

    expect(setQuoteClient).toHaveBeenCalledWith("quote1", null);
    expect(result).toEqual({ success: "Saved. The request no longer belongs to a client." });
  });

  it("explains each refusal", async () => {
    const { saveQuoteClient } = await actions();
    setQuoteClient.mockResolvedValue("dedicated-needs-client");
    expect(await saveQuoteClient("quote1", form({ clientId: "" }))).toEqual({
      error: "A dedicated booking always belongs to a client. Move it to another client instead.",
    });
    setQuoteClient.mockResolvedValue("no-client");
    expect(await saveQuoteClient("quote1", form({ clientId: "gone" }))).toEqual({
      error: "That client no longer exists or has been switched off.",
    });
    setQuoteClient.mockResolvedValue("not-found");
    expect(await saveQuoteClient("quote1", form({ clientId: "client1" }))).toEqual({ error: "This request no longer exists." });
    setQuoteClient.mockResolvedValue("unchanged");
    expect(await saveQuoteClient("quote1", form({ clientId: "client1" }))).toEqual({ success: "Nothing to save." });
    expect(refreshAdminData).not.toHaveBeenCalled();
  });

  it("does not look up ids no client could have", async () => {
    const { saveQuoteClient } = await actions();
    expect(await saveQuoteClient("quote1", form({ clientId: "x".repeat(65) }))).toEqual({ error: "Choose a client." });
    expect(await saveQuoteClient("", form({ clientId: "client1" }))).toEqual({ error: "This request no longer exists." });
    expect(setQuoteClient).not.toHaveBeenCalled();
  });
});
