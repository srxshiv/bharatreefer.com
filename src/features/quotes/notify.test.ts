import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BANDS } from "@/config/materials";
import { DEFAULT_BUSINESS } from "@/config/site";
import type { EmailOutcome, OutgoingEmail } from "@/lib/email";

const sendEmail = vi.fn<(email: OutgoingEmail) => Promise<EmailOutcome>>();
const recordNotification = vi.fn<(quoteId: string, body: string) => Promise<void>>();
const getSiteContent = vi.fn();
const findUnique = vi.fn();
const quoteRecipients = vi.fn<(quote: { email: string | null; clientId: string | null }) => Promise<string[]>>();

vi.mock("@/lib/email", () => ({ sendEmail }));
vi.mock("./data", () => ({ recordNotification }));
vi.mock("@/features/content/data", () => ({ getSiteContent }));
vi.mock("@/lib/db", () => ({ db: () => ({ quoteRequest: { findUnique } }) }));
vi.mock("@/features/clients/recipients", () => ({ quoteRecipients }));

/** A request as the notifier reads it from the database: sent from the website, no client. */
const stored = {
  id: "quote-id-1",
  reference: "BR-7K3Q9F",
  status: "NEW",
  originCity: "Ludhiana",
  originState: "Punjab",
  destinationCity: "Mumbai",
  destinationState: "Maharashtra",
  material: "FROZEN",
  quantityKg: 12_500 as number | null,
  loadDescription: null as string | null,
  dedicated: false,
  loadType: "FULL_LOAD",
  truckPlan: [{ capacityKg: 16_000, count: 1 }],
  pickupDate: null as Date | null,
  deliveryDate: null as Date | null,
  notes: null,
  contactName: "Asha Verma",
  companyName: null as string | null,
  phone: "+919871094268",
  email: "asha@example.com" as string | null,
  quotedAmount: null as number | null,
  promoCode: null as string | null,
  viaPortal: false,
  clientId: null as string | null,
  client: null as { companyName: string; disabledAt: Date | null } | null,
  createdBy: null as { name: string; role: "ADMIN" | "STAFF" } | null,
  referrer: null as { name: string } | null,
};

/** The same request filed under a registered client with two addresses. */
const forClient = {
  ...stored,
  companyName: "Verma Fresh Foods",
  clientId: "client-1",
  client: { companyName: "Verma Fresh Foods", disabledAt: null },
};
const CLIENT_ADDRESSES = ["accounts@verma.example", "asha@example.com"];

/** A dedicated booking a team member entered for that client: booked, no weight, no price. */
const dedicatedBooking = {
  ...forClient,
  status: "QUOTED",
  quantityKg: null,
  loadDescription: "32 ft, 14 pallets",
  dedicated: true,
  truckPlan: [],
  deliveryDate: new Date("2026-12-20T00:00:00Z"),
  createdBy: { name: "Priya Sharma", role: "STAFF" as const },
};

async function notifier() {
  vi.resetModules();
  return import("./notify");
}

async function notify(options?: { confirmToCustomer?: boolean }) {
  const { notifyNewQuoteRequest } = await notifier();
  await notifyNewQuoteRequest("quote-id-1", options);
}

async function quoted() {
  const { notifyQuoted } = await notifier();
  await notifyQuoted("quote-id-1");
}

/** The emails sent, in order. */
function sent(): OutgoingEmail[] {
  return sendEmail.mock.calls.map(([email]) => email);
}

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "postgresql://user@localhost:5432/test");
  vi.stubEnv("IP_HASH_SALT", "x".repeat(64));
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://bharatreefer.com");
  vi.spyOn(console, "error").mockImplementation(() => {});
  recordNotification.mockResolvedValue();
  getSiteContent.mockResolvedValue({
    business: { ...DEFAULT_BUSINESS, alertEmail: "desk@bharatreefer.com" },
    bands: DEFAULT_BANDS,
  });
  findUnique.mockResolvedValue(stored);
  // What the real one does for a request without a client: its own address, if it has one.
  quoteRecipients.mockImplementation(async (quote) => (quote.email ? [quote.email] : []));
  sendEmail.mockResolvedValue({ status: "sent" });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  sendEmail.mockReset();
  recordNotification.mockReset();
  getSiteContent.mockReset();
  findUnique.mockReset();
  quoteRecipients.mockReset();
});

describe("notifyNewQuoteRequest", () => {
  it("alerts dispatch and confirms to the customer, each able to reply to the other", async () => {
    await notify();

    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "quote-id-1" } }));
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [toDispatch, toCustomer] = sent();

    expect(toDispatch.to).toBe("desk@bharatreefer.com");
    expect(toDispatch.replyTo).toBe("asha@example.com");
    expect(toDispatch.subject).toBe("New quote request BR-7K3Q9F: Ludhiana to Mumbai, 12,500 kg frozen");
    expect(toDispatch.text).toContain("Asha Verma asked for a quote from the website.");
    expect(toDispatch.text).toContain("https://bharatreefer.com/desk/quotes/quote-id-1");

    expect(toCustomer.to).toEqual(["asha@example.com"]);
    expect(toCustomer.replyTo).toBe("desk@bharatreefer.com");
    expect(toCustomer.subject).toBe("We received your quote request BR-7K3Q9F");
    // No client, so nothing points at the portal.
    expect(toCustomer.text).not.toContain("/client/");

    expect(recordNotification.mock.calls).toEqual([
      ["quote-id-1", "New-request alert emailed to desk@bharatreefer.com"],
      ["quote-id-1", "Confirmation emailed to asha@example.com"],
    ]);
  });

  it("falls back to the public email when no alert address is set", async () => {
    getSiteContent.mockResolvedValue({ business: DEFAULT_BUSINESS, bands: DEFAULT_BANDS });
    findUnique.mockResolvedValue({ ...stored, email: null });
    await notify();

    expect(sent()[0].to).toBe(DEFAULT_BUSINESS.email);
  });

  it("only alerts dispatch when there is nobody to write to", async () => {
    findUnique.mockResolvedValue({ ...stored, email: null });
    await notify();

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sent()[0].replyTo).toBeUndefined();
    expect(recordNotification).toHaveBeenCalledTimes(1);
  });

  it("leaves the customer out when the team member entering the request says so", async () => {
    findUnique.mockResolvedValue({ ...stored, createdBy: { name: "Priya Sharma", role: "STAFF" } });
    await notify({ confirmToCustomer: false });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [toDispatch] = sent();
    expect(toDispatch.to).toBe("desk@bharatreefer.com");
    // Dispatch can still reply to the customer.
    expect(toDispatch.replyTo).toBe("asha@example.com");
    expect(toDispatch.text).toContain("Priya Sharma (staff) entered this request for Asha Verma.");
  });

  it("names the promo code and whose it was", async () => {
    findUnique.mockResolvedValue({ ...stored, promoCode: "PRIYA", referrer: { name: "Priya Sharma" } });
    await notify();

    expect(sent()[0].text).toContain("Promo code: PRIYA (Priya Sharma)");
  });

  it("writes to every address of the request's client in one email", async () => {
    findUnique.mockResolvedValue(forClient);
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    await notify();

    expect(quoteRecipients).toHaveBeenCalledWith(expect.objectContaining({ email: "asha@example.com", clientId: "client-1" }));
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [toDispatch, toCustomer] = sent();
    expect(toCustomer.to).toEqual(CLIENT_ADDRESSES);
    expect(toCustomer.text).toContain("Open in your portal: https://bharatreefer.com/client/requests/quote-id-1");
    expect(toDispatch.text).toContain("Client: Verma Fresh Foods");
    // Dispatch's own alert opens the panel, never the portal.
    expect(toDispatch.text).not.toContain("/client/");

    expect(recordNotification.mock.calls[1]).toEqual([
      "quote-id-1",
      "Confirmation emailed to accounts@verma.example, asha@example.com",
    ]);
  });

  it("tells dispatch when the client sent it from their portal", async () => {
    findUnique.mockResolvedValue({ ...forClient, viaPortal: true });
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    await notify();

    expect(sent()[0].text).toContain("Asha Verma of Verma Fresh Foods sent this request from the client portal.");
  });

  it("writes to a client's addresses even when the request itself has none", async () => {
    findUnique.mockResolvedValue({ ...forClient, email: null });
    quoteRecipients.mockResolvedValue(["accounts@verma.example"]);
    await notify();

    const [toDispatch, toCustomer] = sent();
    expect(toCustomer.to).toEqual(["accounts@verma.example"]);
    // Replies from dispatch reach the client's first address.
    expect(toDispatch.replyTo).toBe("accounts@verma.example");
  });

  it("leaves the portal button off for a client that has been switched off", async () => {
    findUnique.mockResolvedValue({ ...forClient, client: { companyName: "Verma Fresh Foods", disabledAt: new Date() } });
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    await notify();

    const [, toCustomer] = sent();
    expect(toCustomer.to).toEqual(CLIENT_ADDRESSES);
    expect(toCustomer.text).not.toContain("Open in your portal");
  });

  it("sends a dedicated booking its confirmation instead, and only that", async () => {
    findUnique.mockResolvedValue(dedicatedBooking);
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    await notify();

    // The alert and one email to the customer: never "we received your request" as well.
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [toDispatch, toCustomer] = sent();
    expect(toDispatch.subject).toBe("New booking BR-7K3Q9F: Ludhiana to Mumbai, dedicated, frozen");
    expect(toDispatch.text).toContain("Priya Sharma (staff) booked a dedicated truck for Verma Fresh Foods.");

    expect(toCustomer.to).toEqual(CLIENT_ADDRESSES);
    expect(toCustomer.subject).toBe("Your booking BR-7K3Q9F is confirmed: Ludhiana to Mumbai");
    expect(toCustomer.text).toContain("Load details: 32 ft, 14 pallets");
    expect(toCustomer.text).toContain("Delivery: 20 Dec 2026");
    expect(toCustomer.text).not.toContain("Quote:");
    expect(sent().some((email) => email.subject.startsWith("We received"))).toBe(false);

    expect(recordNotification.mock.calls).toEqual([
      ["quote-id-1", "New-request alert emailed to desk@bharatreefer.com"],
      ["quote-id-1", "Booking confirmation emailed to accounts@verma.example, asha@example.com"],
    ]);
  });

  it("only alerts dispatch about a dedicated booking when the box was not ticked", async () => {
    findUnique.mockResolvedValue(dedicatedBooking);
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    await notify({ confirmToCustomer: false });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sent()[0].to).toBe("desk@bharatreefer.com");
  });

  it("records a failed send in the timeline so dispatch can see it", async () => {
    sendEmail
      .mockResolvedValueOnce({ status: "sent" })
      .mockResolvedValueOnce({ status: "failed", reason: "Mailbox does not exist" });
    await notify();

    expect(recordNotification.mock.calls).toEqual([
      ["quote-id-1", "New-request alert emailed to desk@bharatreefer.com"],
      ["quote-id-1", "Confirmation could not be emailed to asha@example.com"],
    ]);
  });

  it("leaves the timeline alone when email is not configured", async () => {
    sendEmail.mockResolvedValue({ status: "skipped" });
    await notify();

    expect(recordNotification).not.toHaveBeenCalled();
  });

  it("sends nothing for a request that no longer exists", async () => {
    findUnique.mockResolvedValue(null);
    await notify();

    expect(sendEmail).not.toHaveBeenCalled();
    expect(recordNotification).not.toHaveBeenCalled();
  });

  it("never throws, even if recording the result fails", async () => {
    recordNotification.mockRejectedValue(new Error("database is down"));

    await expect(notify()).resolves.toBeUndefined();
  });

  it("never throws when the request cannot be read", async () => {
    findUnique.mockRejectedValue(new Error("database is down"));

    await expect(notify()).resolves.toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("notifyQuoted", () => {
  const booked = {
    ...forClient,
    status: "QUOTED",
    quotedAmount: 48_500,
    pickupDate: new Date("2026-12-18T00:00:00Z"),
    deliveryDate: new Date("2026-12-20T00:00:00Z"),
  };

  it("emails the quote to every address of the client, and says so in the timeline", async () => {
    findUnique.mockResolvedValue(booked);
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    await quoted();

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [email] = sent();
    expect(email.to).toEqual(CLIENT_ADDRESSES);
    expect(email.replyTo).toBe("desk@bharatreefer.com");
    expect(email.subject).toBe("Your quote BR-7K3Q9F: ₹48,500, Ludhiana to Mumbai");
    expect(email.text).toContain("Pickup: 18 Dec 2026");
    expect(email.text).toContain("Delivery: 20 Dec 2026");
    expect(email.text).toContain("Open in your portal: https://bharatreefer.com/client/requests/quote-id-1");

    expect(recordNotification.mock.calls).toEqual([
      ["quote-id-1", "Quote emailed to accounts@verma.example, asha@example.com"],
    ]);
  });

  it("writes to the request's own address when it belongs to no client", async () => {
    findUnique.mockResolvedValue({ ...stored, status: "QUOTED", quotedAmount: 48_500 });
    await quoted();

    expect(sent()[0].to).toEqual(["asha@example.com"]);
    expect(recordNotification.mock.calls).toEqual([["quote-id-1", "Quote emailed to asha@example.com"]]);
  });

  it("sends a dedicated booking its confirmation, which has no price", async () => {
    findUnique.mockResolvedValue(dedicatedBooking);
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    await quoted();

    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [email] = sent();
    expect(email.to).toEqual(CLIENT_ADDRESSES);
    expect(email.subject).toBe("Your booking BR-7K3Q9F is confirmed: Ludhiana to Mumbai");
    expect(email.text).not.toContain("Quote:");
    expect(recordNotification.mock.calls).toEqual([
      ["quote-id-1", "Booking confirmation emailed to accounts@verma.example, asha@example.com"],
    ]);
  });

  it("sends nothing unless the request is Quoted, priced and has someone to write to", async () => {
    findUnique.mockResolvedValue({ ...booked, status: "CONTACTED" });
    await quoted();
    findUnique.mockResolvedValue({ ...booked, quotedAmount: null });
    await quoted();
    findUnique.mockResolvedValue({ ...booked, email: null });
    quoteRecipients.mockResolvedValue([]);
    await quoted();
    findUnique.mockResolvedValue(null);
    await quoted();

    expect(sendEmail).not.toHaveBeenCalled();
    expect(recordNotification).not.toHaveBeenCalled();
  });

  it("records a quote that could not be sent", async () => {
    findUnique.mockResolvedValue(booked);
    quoteRecipients.mockResolvedValue(CLIENT_ADDRESSES);
    sendEmail.mockResolvedValue({ status: "failed", reason: "Mailbox does not exist" });
    await quoted();

    expect(recordNotification.mock.calls).toEqual([
      ["quote-id-1", "Quote could not be emailed to accounts@verma.example, asha@example.com"],
    ]);
  });

  it("never throws", async () => {
    findUnique.mockRejectedValue(new Error("database is down"));

    await expect(quoted()).resolves.toBeUndefined();
  });
});
