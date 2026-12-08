import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BUSINESS } from "@/config/site";
import type { EmailOutcome, OutgoingEmail } from "@/lib/email";

// The database, the mailer and the recipients lookup are stood in for, so these tests cover
// what the notices decide: who is written to, when, what the timeline says, and what happens
// when a send fails.

const sendEmail = vi.fn<(email: OutgoingEmail) => Promise<EmailOutcome>>();
const quoteRecipients = vi.fn<(quote: { email: string | null; clientId: string | null }) => Promise<string[]>>();
const getSiteContent = vi.fn();
const findAssignments = vi.fn();
const updateAssignments = vi.fn();
const findVehicle = vi.fn();
const createActivity = vi.fn();

vi.mock("@/lib/email", () => ({ sendEmail }));
vi.mock("@/features/clients/recipients", () => ({ quoteRecipients }));
vi.mock("@/features/content/data", () => ({ getSiteContent }));
vi.mock("@/lib/db", () => ({
  db: () => ({
    truckAssignment: { findMany: findAssignments, updateMany: updateAssignments },
    vehicle: { findUnique: findVehicle },
    quoteActivity: { create: createActivity },
  }),
}));

/** 11:30 am in India on 7 Dec 2026: after that morning's 8 am. */
const NOW = new Date("2026-12-07T06:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const vehicle = {
  plateNumber: "HR55AR6518",
  capacityKg: 9000,
  driverName: "Ramesh",
  driverPhone: "+919812345678",
  trackingUrl: "https://track.example.in/t/AB12",
  // Set three days ago: still working.
  trackingUrlSetAt: new Date("2026-12-04T06:00:00Z"),
};

function request(extra: Record<string, unknown> = {}) {
  return {
    id: "q1",
    reference: "BR-7K3Q9F",
    contactName: "Asha Verma",
    email: null as string | null,
    clientId: "c1" as string | null,
    client: { disabledAt: null as Date | null } as { disabledAt: Date | null } | null,
    dedicated: false,
    originCity: "Azadpur",
    destinationCity: "Jaipur",
    pickupDate: null as Date | null,
    deliveryDate: day("2026-12-07") as Date | null,
    ...extra,
  };
}

function assignment(id: string, quoteRequest = request(), extra: Record<string, unknown> = {}) {
  return { id, loadKg: 2500, vehicle, quoteRequest, ...extra };
}

async function load() {
  vi.resetModules();
  return import("./notices");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://bharatreefer.com");
  vi.spyOn(console, "error").mockImplementation(() => {});
  getSiteContent.mockResolvedValue({ business: { ...DEFAULT_BUSINESS, alertEmail: "desk@bharatreefer.com" } });
  quoteRecipients.mockResolvedValue(["accounts@verma.in", "asha@verma.in"]);
  sendEmail.mockResolvedValue({ status: "sent" });
  updateAssignments.mockResolvedValue({ count: 1 });
  createActivity.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const mock of [sendEmail, quoteRecipients, getSiteContent, findAssignments, updateAssignments, findVehicle, createActivity]) mock.mockReset();
});

describe("sendDueTruckNotices", () => {
  it("finds requests by their dates, not by whether they left an email", async () => {
    findAssignments.mockResolvedValue([]);
    const { sendDueTruckNotices } = await load();
    await sendDueTruckNotices({ quoteId: "q1" });

    const { where } = findAssignments.mock.calls[0][0];
    const soon = { gte: day("2026-12-07"), lte: day("2026-12-08") };
    expect(where).toMatchObject({ deliveredAt: null, noticeSentAt: null, quoteRequestId: "q1" });
    expect(where.quoteRequest).toEqual({
      status: "QUOTED",
      OR: [{ pickupDate: soon }, { deliveryDate: soon }, { pickupDate: null, deliveryDate: null }],
    });
  });

  it("emails every address of the request's client in one send, the moment a truck is allotted for a delivery today", async () => {
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 1, failed: 0 });

    // The request itself has no email: its client's addresses are who gets it.
    expect(quoteRecipients).toHaveBeenCalledWith(expect.objectContaining({ email: null, clientId: "c1" }));
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [email] = sendEmail.mock.calls[0];
    expect(email.to).toEqual(["accounts@verma.in", "asha@verma.in"]);
    expect(email.replyTo).toBe("desk@bharatreefer.com");
    expect(email.subject).toBe("Your truck for BR-7K3Q9F: HR 55 AR 6518, delivery 7 Dec 2026");
    expect(email.text).toContain("Track your truck: https://track.example.in/t/AB12");
    expect(updateAssignments).toHaveBeenCalledWith({ where: { id: "a1", noticeSentAt: null }, data: { noticeSentAt: NOW } });
    expect(createActivity).toHaveBeenCalledWith({
      data: { quoteRequestId: "q1", type: "NOTIFICATION", body: "Truck details (HR 55 AR 6518) emailed to accounts@verma.in, asha@verma.in" },
    });
  });

  it("announces a request with no dates at once, and a dedicated booking as the whole truck", async () => {
    const dedicated = request({ dedicated: true, pickupDate: null, deliveryDate: null });
    findAssignments.mockResolvedValue([assignment("a1", dedicated, { loadKg: 9000, vehicle: { ...vehicle, trackingUrl: null, trackingUrlSetAt: null } })]);
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 1, failed: 0 });

    const [email] = sendEmail.mock.calls[0];
    expect(email.subject).toBe("Your truck for BR-7K3Q9F: HR 55 AR 6518");
    expect(email.text).toContain("Truck: HR 55 AR 6518, 9 t truck, the whole truck");
    // No tracking link to open, so a client gets their request in the portal instead.
    expect(email.text).toContain("Open in your portal: https://bharatreefer.com/client/requests/q1");
  });

  it("leaves the portal button off for a client who has been switched off", async () => {
    const off = request({ client: { disabledAt: new Date("2026-12-01T00:00:00Z") } });
    findAssignments.mockResolvedValue([assignment("a1", off, { vehicle: { ...vehicle, trackingUrl: null } })]);
    const { sendDueTruckNotices } = await load();
    await sendDueTruckNotices();
    expect(sendEmail.mock.calls[0][0].text).not.toContain("Open in your portal");
  });

  it("lists every truck of a request in one email", async () => {
    const other = { ...vehicle, plateNumber: "HR55AR6348", trackingUrl: null };
    findAssignments.mockResolvedValue([assignment("a1"), assignment("a2", request(), { vehicle: other })]);
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 1, failed: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].text).toContain("Truck 2: HR 55 AR 6348");
    expect(createActivity.mock.calls[0][0].data.body).toBe("Truck details (HR 55 AR 6518, HR 55 AR 6348) emailed to accounts@verma.in, asha@verma.in");
  });

  it("waits for 8 am the day before a later pickup or delivery", async () => {
    findAssignments.mockResolvedValue([assignment("a1", request({ pickupDate: day("2026-12-08"), deliveryDate: day("2026-12-10") }))]);
    // 7 am in India on 7 Dec.
    vi.setSystemTime(new Date("2026-12-07T01:30:00Z"));
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 0, failed: 0 });
    expect(sendEmail).not.toHaveBeenCalled();

    vi.setSystemTime(NOW);
    expect(await sendDueTruckNotices()).toEqual({ sent: 1, failed: 0 });
    expect(sendEmail.mock.calls[0][0].subject).toContain("pickup 8 Dec 2026");
  });

  it("neither claims nor sends when nobody can be written to", async () => {
    quoteRecipients.mockResolvedValue([]);
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 0, failed: 0 });
    expect(updateAssignments).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(createActivity).not.toHaveBeenCalled();
  });

  it("does not send what another run has already claimed", async () => {
    updateAssignments.mockResolvedValue({ count: 0 });
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 0, failed: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("releases its claim when the email fails, so the next run tries again", async () => {
    sendEmail.mockResolvedValue({ status: "failed", reason: "Mailbox does not exist" });
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 0, failed: 1 });
    expect(updateAssignments).toHaveBeenLastCalledWith({ where: { id: { in: ["a1"] } }, data: { noticeSentAt: null } });
    expect(createActivity).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    findAssignments.mockRejectedValue(new Error("connection lost"));
    const { sendDueTruckNotices } = await load();
    expect(await sendDueTruckNotices()).toEqual({ sent: 0, failed: 0 });
  });
});

describe("notifyTripStarted", () => {
  const startedAt = new Date("2026-12-07T05:59:58Z");
  const onTrip = { ...vehicle, status: "ON_TRIP", tripStartedAt: startedAt };

  it("emails each request on board once, with the live location, and notes it on the timeline", async () => {
    findVehicle.mockResolvedValue(onTrip);
    findAssignments.mockResolvedValue([
      assignment("a1"),
      assignment("a2", request({ id: "q2", reference: "BR-2B8M4T", contactName: "Imran", email: "imran@example.com", clientId: null, client: null })),
    ]);
    quoteRecipients.mockImplementation(async (quote) => (quote.clientId ? ["accounts@verma.in", "asha@verma.in"] : ["imran@example.com"]));
    const { notifyTripStarted } = await load();
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 2, failed: 0 });

    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [first, second] = sendEmail.mock.calls.map(([email]) => email);
    expect(first.to).toEqual(["accounts@verma.in", "asha@verma.in"]);
    expect(first.subject).toBe("On the road: your load BR-7K3Q9F, Azadpur to Jaipur");
    expect(first.text).toContain("Driver: Ramesh, +91 98123 45678");
    expect(first.text).toContain("Track your load: https://track.example.in/t/AB12");
    expect(second.to).toEqual(["imran@example.com"]);
    expect(createActivity.mock.calls.map(([call]) => call.data)).toEqual([
      {
        quoteRequestId: "q1",
        type: "NOTIFICATION",
        body: "On-the-road notice for HR 55 AR 6518 emailed to accounts@verma.in, asha@verma.in: https://track.example.in/t/AB12",
      },
      { quoteRequestId: "q2", type: "NOTIFICATION", body: "On-the-road notice for HR 55 AR 6518 emailed to imran@example.com: https://track.example.in/t/AB12" },
    ]);
    // It names the truck and driver, so the "which truck is coming" notice is not sent after it.
    expect(updateAssignments).toHaveBeenCalledWith({ where: { id: { in: ["a1"] }, noticeSentAt: null }, data: { noticeSentAt: NOW } });
  });

  it("still goes when the truck's link is too old to work, without it", async () => {
    findVehicle.mockResolvedValue({ ...onTrip, trackingUrlSetAt: new Date("2026-11-10T06:00:00Z") });
    findAssignments.mockResolvedValue([assignment("a1", request({ dedicated: true }), { loadKg: 9000 })]);
    const { notifyTripStarted } = await load();
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 1, failed: 0 });

    const [email] = sendEmail.mock.calls[0];
    expect(email.text).not.toContain("track.example.in");
    expect(email.text).toContain("On this truck: The whole truck");
    expect(email.text).toContain("Open in your portal: https://bharatreefer.com/client/requests/q1");
    expect(createActivity.mock.calls[0][0].data.body).toBe("On-the-road notice for HR 55 AR 6518 emailed to accounts@verma.in, asha@verma.in");
  });

  it("sends one email for a request, even if it is on the truck in two parts", async () => {
    findVehicle.mockResolvedValue(onTrip);
    findAssignments.mockResolvedValue([assignment("a1"), assignment("a2")]);
    const { notifyTripStarted } = await load();
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 1, failed: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].text).toContain("On this truck: 5,000 kg");
  });

  it("says nothing about a trip that is over, or is not the one it was called for", async () => {
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { notifyTripStarted } = await load();

    findVehicle.mockResolvedValue({ ...onTrip, status: "AVAILABLE", tripStartedAt: null });
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 0, failed: 0 });
    findVehicle.mockResolvedValue({ ...onTrip, tripStartedAt: new Date("2026-12-07T05:59:59Z") });
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 0, failed: 0 });
    findVehicle.mockResolvedValue(null);
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 0, failed: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("skips a request nobody can be written to, leaving its timeline alone", async () => {
    quoteRecipients.mockResolvedValue([]);
    findVehicle.mockResolvedValue(onTrip);
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { notifyTripStarted } = await load();
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 0, failed: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(createActivity).not.toHaveBeenCalled();
  });

  it("records a failed send on the timeline, and leaves the truck notice to go as usual", async () => {
    sendEmail.mockResolvedValue({ status: "failed", reason: "Mailbox does not exist" });
    findVehicle.mockResolvedValue(onTrip);
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { notifyTripStarted } = await load();
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 0, failed: 1 });
    expect(createActivity.mock.calls[0][0].data.body).toBe("On-the-road notice for HR 55 AR 6518 could not be emailed to accounts@verma.in, asha@verma.in");
    expect(updateAssignments).not.toHaveBeenCalled();
  });

  it("leaves no trace when email is not set up, and never throws", async () => {
    sendEmail.mockResolvedValue({ status: "skipped" });
    findVehicle.mockResolvedValue(onTrip);
    findAssignments.mockResolvedValue([assignment("a1")]);
    const { notifyTripStarted } = await load();
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 0, failed: 0 });
    expect(createActivity).not.toHaveBeenCalled();

    findVehicle.mockRejectedValue(new Error("connection lost"));
    expect(await notifyTripStarted("v1", startedAt)).toEqual({ sent: 0, failed: 0 });
  });
});

describe("notifyTripEnded", () => {
  const endedAt = new Date("2026-12-07T05:59:59Z");
  const truck = { plateNumber: "HR55AR6518", capacityKg: 9000 };
  const done = (extra: Record<string, unknown> = {}) => request({ status: "COMPLETED", ...extra });

  it("emails each request the trip delivered once, finding exactly that trip's loads", async () => {
    findVehicle.mockResolvedValue(truck);
    findAssignments.mockResolvedValue([
      { loadKg: 2500, quoteRequest: done() },
      { loadKg: 500, quoteRequest: done() },
      { loadKg: 9000, quoteRequest: done({ id: "q2", reference: "BR-2B8M4T", dedicated: true, clientId: null, client: null }) },
    ]);
    const { notifyTripEnded } = await load();
    expect(await notifyTripEnded("v1", endedAt)).toEqual({ sent: 2, failed: 0 });

    expect(findAssignments).toHaveBeenCalledWith(expect.objectContaining({ where: { vehicleId: "v1", deliveredAt: endedAt } }));
    const [first, second] = sendEmail.mock.calls.map(([email]) => email);
    expect(first.to).toEqual(["accounts@verma.in", "asha@verma.in"]);
    expect(first.subject).toBe("Delivered: your load BR-7K3Q9F, Azadpur to Jaipur");
    expect(first.text).toContain("On this truck: 3,000 kg");
    expect(first.text).toContain("Delivered: 7 Dec 2026, 11:29 am");
    expect(first.text).toContain("Open in your portal: https://bharatreefer.com/client/requests/q1");
    expect(second.text).toContain("On this truck: The whole truck");
    expect(second.text).not.toContain("Open in your portal");
    expect(createActivity.mock.calls.map(([call]) => call.data.body)).toEqual([
      "Delivery notice for HR 55 AR 6518 emailed to accounts@verma.in, asha@verma.in",
      "Delivery notice for HR 55 AR 6518 emailed to accounts@verma.in, asha@verma.in",
    ]);
  });

  it("says only part has arrived while more of the request is still to come", async () => {
    findVehicle.mockResolvedValue(truck);
    findAssignments.mockResolvedValue([{ loadKg: 2500, quoteRequest: request({ status: "QUOTED" }) }]);
    const { notifyTripEnded } = await load();
    await notifyTripEnded("v1", endedAt);
    const [email] = sendEmail.mock.calls[0];
    expect(email.subject).toBe("Part delivered: your load BR-7K3Q9F, Azadpur to Jaipur");
    expect(email.text).toContain("has delivered its part of your load");
  });

  it("writes to nobody about a request taken back or lost since, or with no address", async () => {
    findVehicle.mockResolvedValue(truck);
    findAssignments.mockResolvedValue([
      { loadKg: 2500, quoteRequest: request({ status: "LOST" }) },
      { loadKg: 2500, quoteRequest: done({ id: "q3" }) },
    ]);
    quoteRecipients.mockResolvedValue([]);
    const { notifyTripEnded } = await load();
    expect(await notifyTripEnded("v1", endedAt)).toEqual({ sent: 0, failed: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(createActivity).not.toHaveBeenCalled();
  });

  it("records a failed send, leaves no trace when email is not set up, and never throws", async () => {
    findVehicle.mockResolvedValue(truck);
    findAssignments.mockResolvedValue([{ loadKg: 2500, quoteRequest: done() }]);
    sendEmail.mockResolvedValue({ status: "failed", reason: "Resend responded 500" });
    const { notifyTripEnded } = await load();
    expect(await notifyTripEnded("v1", endedAt)).toEqual({ sent: 0, failed: 1 });
    expect(createActivity.mock.calls[0][0].data.body).toBe("Delivery notice for HR 55 AR 6518 could not be emailed to accounts@verma.in, asha@verma.in");

    createActivity.mockClear();
    sendEmail.mockResolvedValue({ status: "skipped" });
    expect(await notifyTripEnded("v1", endedAt)).toEqual({ sent: 0, failed: 0 });
    expect(createActivity).not.toHaveBeenCalled();

    findVehicle.mockRejectedValue(new Error("connection lost"));
    expect(await notifyTripEnded("v1", endedAt)).toEqual({ sent: 0, failed: 0 });
  });
});
