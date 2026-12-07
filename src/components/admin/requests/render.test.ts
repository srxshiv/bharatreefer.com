import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FLEET } from "@/config/fleet";
import { DEFAULT_BANDS, type MaterialId } from "@/config/materials";
import { DEFAULT_BUSINESS } from "@/config/site";
import type { ClientOption } from "@/features/clients/types";
import type { FleetLoadRequest } from "@/features/fleet/types";
import type { QuoteAssignment } from "@/features/fleet/data";
import type { InboxRow, QuoteDetail } from "@/features/quotes/admin";

// What the desk shows for each kind of request, checked on the HTML the components render:
// a weighed request, a dedicated booking (no weight, no price, whole trucks), one filed under
// a registered client and one sent from the client portal. The session, the database and the
// router are stood in for; nothing here clicks or types.

const data = vi.hoisted(() => ({
  requireUser: vi.fn(),
  listClientOptions: vi.fn(),
  getSiteContent: vi.fn(),
  getQuoteAssignments: vi.fn(),
  getQuoteLoadRequests: vi.fn(),
  getQuoteRequest: vi.fn(),
  listReferrers: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children?: ReactNode; className?: string }) =>
    createElement("a", { href, className }, children),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/features/quotes/admin-actions", () => ({
  bulkMoveQuoteStage: vi.fn(),
  createRequestForCustomer: vi.fn(),
  moveQuoteStage: vi.fn(),
  saveQuoteClient: vi.fn(),
  saveQuoteNote: vi.fn(),
  saveQuoteReferrer: vi.fn(),
  saveQuoteUpdate: vi.fn(),
}));
vi.mock("@/features/auth/session", () => ({ requireUser: data.requireUser }));
vi.mock("@/features/clients/data", () => ({ listClientOptions: data.listClientOptions }));
vi.mock("@/features/content/data", () => ({ getSiteContent: data.getSiteContent }));
vi.mock("@/features/fleet/data", () => ({
  getQuoteAssignments: data.getQuoteAssignments,
  getQuoteLoadRequests: data.getQuoteLoadRequests,
}));
vi.mock("@/features/quotes/admin", () => ({ getQuoteRequest: data.getQuoteRequest, listReferrers: data.listReferrers }));

import { QuoteUpdateForm } from "../quote-update-form";
import { PipelineBoard } from "./board";
import { ClientForm } from "./client-form";
import { NewRequestForm } from "./new-request-form";
import { QuoteView } from "./quote-view";
import { RequestTable } from "./request-table";

/** A calendar day as the database stores it: midnight UTC. */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const bandLabels = Object.fromEntries(Object.entries(DEFAULT_BANDS).map(([id, band]) => [id, band.label])) as Record<MaterialId, string>;

const acme: ClientOption = {
  id: "client1",
  companyName: "Acme Foods Pvt Ltd",
  contactName: "Rahul Verma",
  phone: "+919871094268",
  emails: ["rahul@acme.in", "accounts@acme.in"],
};

function row(overrides: Partial<InboxRow> = {}): InboxRow {
  return {
    id: "q1",
    reference: "BR-7K3Q9F",
    status: "NEW",
    originCity: "Ludhiana",
    originState: "Punjab",
    destinationCity: "Mumbai",
    destinationState: "Maharashtra",
    material: "CHILLED",
    quantityKg: 12_500,
    loadDescription: null,
    dedicated: false,
    loadType: "FULL_LOAD",
    truckPlan: [{ capacityKg: 16_000, count: 1 }],
    contactName: "Sunil Kumar",
    companyName: "Walk-in Traders",
    phone: "+919820012345",
    quotedAmount: null,
    pickupDate: null,
    deliveryDate: null,
    viaPortal: false,
    createdAt: new Date("2026-12-01T06:30:00Z"),
    promoCode: null,
    clientId: null,
    client: null,
    createdBy: null,
    referrer: null,
    ...overrides,
  };
}

/** A dedicated booking for Acme: booked from the start, with no weight, plan or price. */
const dedicatedRow = (overrides: Partial<InboxRow> = {}) =>
  row({
    id: "q2",
    reference: "BR-DED001",
    status: "QUOTED",
    dedicated: true,
    quantityKg: null,
    loadDescription: "32 ft container, 14 pallets",
    truckPlan: [],
    contactName: "Rahul Verma",
    companyName: "acme",
    clientId: acme.id,
    client: { companyName: acme.companyName, disabled: false },
    createdBy: { name: "Priya Sharma", role: "STAFF" },
    ...overrides,
  });

describe("the request list", () => {
  const table = (rows: InboxRow[]) => renderToStaticMarkup(createElement(RequestTable, { rows, bandLabels, empty: "Nothing" }));

  it("shows a weighed request's weight, load type and delivery date", () => {
    const html = table([row({ pickupDate: day("2026-12-07"), deliveryDate: day("2026-12-09") })]);
    expect(html).toContain("Chilled, 12,500 kg");
    expect(html).toContain("Full load · delivery 9 Dec");
    expect(html).not.toContain("Dedicated");
    expect(html).toContain("Walk-in Traders");
  });

  it("falls back to the pickup date, named as such", () => {
    expect(table([row({ pickupDate: day("2026-12-07") })])).toContain("Full load · pickup 7 Dec");
  });

  it("shows a dedicated booking without a weight or a price, under its client's company", () => {
    const html = table([dedicatedRow({ deliveryDate: day("2026-12-09") })]);
    expect(html).toContain("Chilled, 32 ft container, 14 pallets");
    expect(html).toContain(">Dedicated<");
    expect(html).toContain("Whole truck · delivery 9 Dec");
    expect(html).toContain("Acme Foods Pvt Ltd");
    expect(html).toContain("a registered client");
    expect(html).toContain("No price: dedicated booking");
    expect(html).not.toContain(" kg");
  });

  it("does not repeat the badge for a dedicated booking nobody described", () => {
    const html = table([dedicatedRow({ loadDescription: null })]);
    expect(html).not.toContain("Dedicated truck");
    expect(html).toContain(">Dedicated<");
  });

  it("marks a request sent from the client portal", () => {
    expect(table([row({ viaPortal: true })])).toContain("portal");
    expect(table([row()])).not.toContain("portal");
  });
});

describe("the pipeline board", () => {
  function board(quoted: InboxRow[], contacted: InboxRow[] = [], placedKg: Record<string, number> = {}, placedTrucks: Record<string, number> = {}) {
    const stages = ["NEW", "CONTACTED", "QUOTED"] as const;
    const counts = { ALL: quoted.length + contacted.length, NEW: 0, CONTACTED: contacted.length, QUOTED: quoted.length, COMPLETED: 0, LOST: 0, SPAM: 0 };
    const values = { NEW: 0, CONTACTED: 0, QUOTED: 0, COMPLETED: 0, LOST: 0, SPAM: 0 };
    return renderToStaticMarkup(
      createElement(PipelineBoard, {
        stages,
        columns: { NEW: [], CONTACTED: contacted, QUOTED: quoted },
        counts,
        values,
        placedKg,
        placedTrucks,
        bandLabels,
        now: new Date("2026-12-01T08:30:00Z").getTime(),
        listHref: { NEW: "/desk", CONTACTED: "/desk", QUOTED: "/desk" },
      }),
    );
  }

  it("counts trucks, not kilograms, on a dedicated booking and never asks it for a price", () => {
    const waiting = board([dedicatedRow()]);
    expect(waiting).toContain("Needs a truck");
    expect(waiting).not.toContain("Price quoted");

    const placed = board([dedicatedRow()], [], { q2: 31_000 }, { q2: 2 });
    expect(placed).toContain("2 trucks allotted");
    expect(placed).not.toContain("Price quoted");
    expect(placed).toContain(">Dedicated<");
    expect(placed).toContain("Acme Foods Pvt Ltd");
  });

  it("books a dedicated booking back from Contacted without a quote", () => {
    const html = board([], [dedicatedRow({ status: "CONTACTED" })]);
    expect(html).toContain("Mark booked");
    expect(html).not.toContain("Send quote");
  });

  it("says how much of a weighed request still needs a truck", () => {
    const quoted = row({ status: "QUOTED", quotedAmount: 48_500, deliveryDate: day("2026-12-09") });
    expect(board([quoted])).toContain("Needs a truck");
    expect(board([quoted], [], { q1: 4_000 }, { q1: 1 })).toContain("8,500 kg needs a truck");
    expect(board([quoted], [], { q1: 12_500 }, { q1: 1 })).toContain("On trucks");
    expect(board([quoted])).toContain("Chilled · 12,500 kg · delivery 9 Dec");
  });

  it("asks a quoted request missing its price or date for the price and the delivery date", () => {
    const html = board([row({ status: "QUOTED", quotedAmount: null, pickupDate: null, deliveryDate: null })]);
    expect(html).toContain("Price quoted");
    expect(html).toContain("Delivery date");
    expect(html).toContain('name="deliveryDate"');
    expect(html).not.toContain('name="pickupDate"');
  });

  it("does not ask once the price and either date are there", () => {
    expect(board([row({ status: "QUOTED", quotedAmount: 48_500, pickupDate: day("2026-12-07") })])).not.toContain("Price quoted");
    expect(board([row({ status: "QUOTED", quotedAmount: 48_500, deliveryDate: day("2026-12-09") })])).not.toContain("Price quoted");
  });
});

describe("the new request form", () => {
  const form = (props: { initialClientId?: string | null; clientUnavailable?: boolean } = {}) =>
    renderToStaticMarkup(
      createElement(NewRequestForm, { fleet: DEFAULT_FLEET, bands: DEFAULT_BANDS, promoCode: "PRIYA", clients: [acme], isAdmin: true, ...props }),
    );

  it("opens with no client, Dedicated locked, the weight and the delivery date only", () => {
    const html = form();
    expect(html).toContain('name="clientId" value=""');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Choose the client first.");
    expect(html).toContain('name="quantityKg"');
    expect(html).toContain('name="deliveryDate"');
    expect(html).not.toContain('name="pickupDate"');
    expect(html).not.toContain('name="loadDescription"');
    expect(html).not.toContain('name="dedicated"');
    expect(html).toContain('name="promoCode" value="PRIYA"');
    expect(html).toContain("Email the customer a confirmation with the reference");
    expect(html).toContain("Create request");
  });

  it("opens with the client from the address chosen and their details filled in", () => {
    const html = form({ initialClientId: acme.id });
    expect(html).toContain(`name="clientId" value="${acme.id}"`);
    expect(html).toContain('value="Acme Foods Pvt Ltd"');
    expect(html).toContain('name="contactName" value="Rahul Verma"');
    expect(html).toContain('name="phone" value="98710 94268"');
    expect(html).toContain('name="email" value="rahul@acme.in"');
    expect(html).toContain("its emails go to rahul@acme.in and accounts@acme.in");
    // With a client, Dedicated can be switched on.
    expect(html).not.toContain('aria-disabled="true"');
    expect(html).not.toContain("Choose the client first.");
  });

  it("says so when the address named a client that cannot be chosen", () => {
    const html = form({ initialClientId: null, clientUnavailable: true });
    expect(html).toContain("has been switched off or no longer exists");
    expect(html).toContain('name="clientId" value=""');
  });

  it("ignores a client id that is not in the list", () => {
    expect(form({ initialClientId: "someone-else" })).toContain('name="clientId" value=""');
  });
});

describe("the status and quote form", () => {
  const form = (props: { dedicated: boolean; startAt?: "QUOTED" }) =>
    renderToStaticMarkup(
      createElement(QuoteUpdateForm, {
        id: "q1",
        status: props.dedicated ? "QUOTED" : "CONTACTED",
        quotedAmount: null,
        pickupDate: null,
        deliveryDate: "2026-12-09",
        ...props,
      }),
    );

  it("edits the price and both dates of a weighed request", () => {
    const html = form({ dedicated: false, startAt: "QUOTED" });
    expect(html).toContain('name="quotedAmount"');
    expect(html).toContain('name="pickupDate"');
    expect(html).toContain('name="deliveryDate"');
    expect(html).toContain('value="2026-12-09"');
    expect(html).toContain("Needed for Quoted.");
    expect(html).toContain("Quoted needs this or the delivery date.");
  });

  it("has no price field for a dedicated booking, which needs nothing to be Quoted", () => {
    const html = form({ dedicated: true });
    expect(html).not.toContain('name="quotedAmount"');
    expect(html).toContain("No price on a dedicated booking");
    expect(html).toContain('name="pickupDate"');
    expect(html).toContain('name="deliveryDate"');
    expect(html).not.toContain("Needed for Quoted.");
  });
});

describe("the client picker on a request", () => {
  const form = (props: { clientId: string | null; current: { companyName: string; disabled: boolean } | null; dedicated: boolean }) =>
    renderToStaticMarkup(createElement(ClientForm, { quoteId: "q1", options: [acme], ...props }));

  it("offers no client, and every client that can be chosen", () => {
    const html = form({ clientId: null, current: null, dedicated: false });
    expect(html).toContain(">No client<");
    expect(html).toContain("Acme Foods Pvt Ltd (Rahul Verma)");
  });

  it("does not let a dedicated booking go without a client", () => {
    const html = form({ clientId: acme.id, current: { companyName: acme.companyName, disabled: false }, dedicated: true });
    expect(html).not.toContain(">No client<");
  });

  it("keeps a switched-off client listed while the request is theirs", () => {
    const html = form({ clientId: "gone", current: { companyName: "Old Dairy", disabled: true }, dedicated: false });
    expect(html).toContain("Old Dairy, switched off");
  });
});

describe("the request view", () => {
  function detail(overrides: Partial<QuoteDetail> = {}): QuoteDetail {
    return { ...row(), email: "sunil@example.com", notes: null, updatedAt: new Date("2026-12-01T06:30:00Z"), activities: [], ...overrides };
  }

  function assignment(overrides: Partial<QuoteAssignment> = {}): QuoteAssignment {
    return {
      id: "a1",
      loadKg: 9_000,
      createdAt: new Date("2026-12-02T05:00:00Z"),
      deliveredAt: null,
      vehicleId: "v1",
      plateNumber: "HR55AR6518",
      capacityKg: 9_000,
      status: "AVAILABLE",
      driverName: "Gurpreet",
      driverPhone: "+919811122233",
      tripStartedAt: null,
      trackingUrl: null,
      ...overrides,
    };
  }

  async function view({
    quote,
    role = "ADMIN",
    assignments = [],
    asks = [],
  }: {
    quote: QuoteDetail;
    role?: "ADMIN" | "STAFF";
    assignments?: QuoteAssignment[];
    asks?: FleetLoadRequest[];
  }): Promise<string> {
    data.requireUser.mockResolvedValue({ id: "u1", name: "Priya Sharma", role, promoCode: "PRIYA" });
    data.getQuoteRequest.mockResolvedValue(quote);
    data.getQuoteAssignments.mockResolvedValue(assignments);
    data.getQuoteLoadRequests.mockResolvedValue(asks);
    return renderToStaticMarkup(await QuoteView({ id: quote.id }));
  }

  beforeEach(() => {
    data.getSiteContent.mockResolvedValue({ business: DEFAULT_BUSINESS, bands: DEFAULT_BANDS });
    data.listClientOptions.mockResolvedValue([acme]);
    data.listReferrers.mockResolvedValue([]);
  });

  const dedicatedDetail = (overrides: Partial<QuoteDetail> = {}) =>
    detail({ ...dedicatedRow(), email: "rahul@acme.in", ...overrides });

  it("shows a website request with its weight, both dates and no client", async () => {
    const html = await view({ quote: detail({ pickupDate: day("2026-12-07"), deliveryDate: day("2026-12-09") }) });
    expect(html).toContain("12,500 kg");
    expect(html).toContain("Pickup date");
    expect(html).toContain("7 Dec 2026");
    expect(html).toContain("Delivery date");
    expect(html).toContain("9 Dec 2026");
    expect(html).toContain("Request received from the website");
    expect(html).toContain("Not filed under a registered client");
    expect(html).not.toContain(">Dedicated<");
    // Not quoted yet, so no trucks section.
    expect(html).not.toContain("Not on a truck yet");
  });

  it("says Not given for a date nobody gave", async () => {
    const html = await view({ quote: detail() });
    expect(html.match(/Not given/g)?.length).toBe(2);
  });

  it("shows a dedicated booking with whole trucks, no price field and no kilograms", async () => {
    const html = await view({
      quote: dedicatedDetail(),
      assignments: [
        assignment({ id: "a1", deliveredAt: new Date("2026-12-03T10:00:00Z") }),
        assignment({
          id: "a2",
          plateNumber: "HR55AR7000",
          capacityKg: 22_000,
          loadKg: 22_000,
          status: "ON_TRIP",
          tripStartedAt: new Date("2026-12-04T03:30:00Z"),
          trackingUrl: "https://maps.app.goo.gl/abc",
        }),
      ],
    });
    expect(html).toContain(">Dedicated<");
    expect(html).toContain("32 ft container, 14 pallets");
    expect(html).toContain("2 trucks allotted");
    expect(html.match(/Whole truck/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).toContain("Add another truck");
    expect(html).not.toContain("View in fleet");
    expect(html).not.toContain("placed");
    expect(html).not.toContain("9,000 kg");
    expect(html).not.toContain("22,000 kg");
    expect(html).not.toContain('name="quotedAmount"');
    expect(html).toContain("On the road since 4 Dec, 9:00 am");
    expect(html).toContain('href="https://maps.app.goo.gl/abc"');
    expect(html).toContain("Dedicated booking entered for the client");
    expect(html).toContain("Has portal access");
    expect(html).toContain("Emails about this request go to rahul@acme.in, accounts@acme.in.");
    expect(html).toContain("Your%20booking%20BR-DED001");
  });

  it("offers a dedicated booking its first truck, and staff an ask", async () => {
    expect(await view({ quote: dedicatedDetail() })).toContain("Choose truck");
    expect(await view({ quote: dedicatedDetail() })).toContain("No truck yet");
    expect(await view({ quote: dedicatedDetail(), role: "STAFF" })).toContain("Request truck");
    expect(await view({ quote: dedicatedDetail(), role: "STAFF", assignments: [assignment()] })).toContain("Request another truck");
  });

  it("points out a dedicated booking whose trucks have all delivered", async () => {
    const html = await view({ quote: dedicatedDetail(), assignments: [assignment({ deliveredAt: new Date("2026-12-03T10:00:00Z") })] });
    expect(html).toContain("Every truck allotted so far has delivered");
  });

  it("shows a dedicated ask as the whole truck", async () => {
    const ask: FleetLoadRequest = {
      id: "ask1",
      quoteId: "q2",
      reference: "BR-DED001",
      material: "CHILLED",
      loadKg: 9_000,
      dedicated: true,
      truckId: "v1",
      plateNumber: "HR55AR6518",
      requestedBy: "Priya Sharma",
      createdAt: "2026-12-02T05:00:00.000Z",
      status: "PENDING",
      decidedBy: null,
    };
    const html = await view({ quote: dedicatedDetail(), role: "STAFF", asks: [ask] });
    expect(html).toContain("Waiting for approval:");
    expect(html).not.toContain("9,000 kg");
  });

  it("keeps the weight progress and the fleet button of a weighed request", async () => {
    const quote = detail({ status: "QUOTED", quotedAmount: 48_500, deliveryDate: day("2026-12-09") });
    const part = await view({ quote, assignments: [assignment({ loadKg: 4_000 })] });
    expect(part).toContain("4,000 kg of 12,500 kg placed");
    expect(part).toContain("width:32%");
    expect(part).toContain("Choose truck");

    const full = await view({ quote, assignments: [assignment({ loadKg: 12_500, capacityKg: 16_000 })] });
    expect(full).toContain("View in fleet");
  });

  it("lets only admins change the client, and shows staff whose it is", async () => {
    const quote = detail({ clientId: acme.id, client: { companyName: acme.companyName, disabled: false }, viaPortal: true });
    const admin = await view({ quote });
    expect(admin).toContain('name="clientId"');
    expect(admin).toContain(`href="/desk/clients/${acme.id}"`);

    const staff = await view({ quote, role: "STAFF" });
    expect(staff).not.toContain('name="clientId"');
    expect(staff).not.toContain("/desk/clients/");
    expect(staff).toContain("Acme Foods Pvt Ltd");
    expect(staff).toContain("Has portal access");
    expect(staff).toContain("Request sent from the client portal");
    expect(staff).toContain("Emails about this request go to rahul@acme.in, accounts@acme.in, sunil@example.com.");
  });

  it("says a switched-off client's portal is off, and that its addresses still get the emails", async () => {
    data.listClientOptions.mockResolvedValue([]);
    const html = await view({ quote: detail({ clientId: "gone", client: { companyName: "Old Dairy", disabled: true } }), role: "STAFF" });
    expect(html).toContain("Portal switched off");
    expect(html).toContain("also go to every address of Old Dairy");
  });

  it("shows a timeline entry nobody wrote as the system's", async () => {
    const html = await view({
      quote: detail({
        activities: [
          {
            id: "act1",
            type: "CLIENT_CHANGE",
            body: "Filed under client Acme Foods Pvt Ltd: it was sent from one of their email addresses",
            createdAt: new Date("2026-12-01T07:00:00Z"),
            author: null,
          },
        ],
      }),
    });
    expect(html).toContain("Filed under client Acme Foods Pvt Ltd");
    expect(html).toContain("System, 1 Dec 2026, 12:30 pm");
  });

  it("is not found for a request the team member may not see", async () => {
    data.requireUser.mockResolvedValue({ id: "u1", name: "Priya Sharma", role: "STAFF", promoCode: "PRIYA" });
    data.getQuoteRequest.mockResolvedValue(null);
    data.getQuoteAssignments.mockResolvedValue([]);
    data.getQuoteLoadRequests.mockResolvedValue([]);
    await expect(QuoteView({ id: "nope" })).rejects.toThrow("NOT_FOUND");
  });
});
