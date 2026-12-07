import { describe, expect, it } from "vitest";
import { DEFAULT_BANDS } from "@/config/materials";
import { DEFAULT_BUSINESS } from "@/config/site";
import { whatsappLink } from "@/lib/whatsapp";
import {
  customerBookingEmail,
  customerConfirmationEmail,
  customerQuoteEmail,
  dispatchNotificationEmail,
  type QuoteEmailData,
} from "./emails";
import { customerWhatsappMessage, dispatchWhatsappMessage } from "./messages";

const context = { business: DEFAULT_BUSINESS, bands: DEFAULT_BANDS };
const labels = { FROZEN: "Frozen", CHILLED: "Chilled", AMBIENT: "Normal" };

const quote: QuoteEmailData = {
  reference: "BR-7K3Q9F",
  originCity: "Ludhiana",
  originState: "Punjab",
  destinationCity: "Mumbai",
  destinationState: "Maharashtra",
  material: "FROZEN",
  quantityKg: 12_500,
  loadDescription: null,
  dedicated: false,
  loadType: "FULL_LOAD",
  trucks: [{ capacityKg: 16_000, count: 1 }],
  pickupDate: "2026-10-12",
  deliveryDate: null,
  notes: "Ice cream, 600 cartons.\nLoading after 6 PM.",
  contactName: "Asha Verma",
  phone: "+919871094268",
  email: "asha@example.com",
};

/** A dedicated booking for a registered client: no weight, no suggested trucks, no price. */
const dedicated: QuoteEmailData = {
  ...quote,
  quantityKg: null,
  loadDescription: "32 ft, 14 pallets of ice cream",
  dedicated: true,
  trucks: [],
  pickupDate: null,
  deliveryDate: "2026-10-14",
  notes: null,
  companyName: "Verma Fresh Foods",
  clientCompany: "Verma Fresh Foods",
  createdBy: "Priya Sharma (staff)",
  portalUrl: "https://bharatreefer.com/client/requests/abc123",
};

const ADMIN_URL = "https://bharatreefer.com/desk/quotes/abc123";
const PORTAL_URL = "https://bharatreefer.com/client/requests/abc123";

/** A day well before the fixture's dates, so "the day before" is still ahead. */
const EARLIER = "2026-10-01";

describe("dispatchNotificationEmail", () => {
  const email = dispatchNotificationEmail(quote, context, ADMIN_URL);

  it("puts the essentials in the subject line", () => {
    expect(email.subject).toBe(
      "New quote request BR-7K3Q9F: Ludhiana to Mumbai, 12,500 kg frozen",
    );
  });

  it("includes the customer, the load and the admin link in both versions", () => {
    for (const body of [email.html, email.text]) {
      expect(body).toContain("Asha Verma");
      expect(body).toContain("+91 98710 94268");
      expect(body).toContain("asha@example.com");
      expect(body).toContain("Ludhiana, Punjab");
      expect(body).toContain("12,500 kg");
      expect(body).toContain("1 × 16 t, full load");
      expect(body).toContain("12 Oct 2026");
      expect(body).toContain(ADMIN_URL);
    }
  });

  it("says the request came from the website, or who entered it for the customer", () => {
    expect(email.text).toContain("Asha Verma asked for a quote from the website.");
    const entered = dispatchNotificationEmail({ ...quote, createdBy: "Priya Sharma (staff)" }, context, ADMIN_URL);
    expect(entered.text).toContain("Priya Sharma (staff) entered this request for Asha Verma.");
    expect(entered.text).not.toContain("from the website");
  });

  it("says when the client sent it from their portal, and names the client", () => {
    const fromPortal = dispatchNotificationEmail(
      { ...quote, viaPortal: true, clientCompany: "Verma Fresh Foods" },
      context,
      ADMIN_URL,
    );
    expect(fromPortal.text).toContain("Asha Verma of Verma Fresh Foods sent this request from the client portal.");
    expect(fromPortal.text).toContain("Client: Verma Fresh Foods");
    expect(fromPortal.text).not.toContain("from the website");
    // A request that belongs to no client has no such row.
    expect(email.text).not.toContain("Client:");
  });

  it("names the client a team member entered it for", () => {
    const entered = dispatchNotificationEmail(
      { ...quote, createdBy: "Priya Sharma (staff)", clientCompany: "Verma Fresh Foods" },
      context,
      ADMIN_URL,
    );
    expect(entered.text).toContain("Priya Sharma (staff) entered this request for Asha Verma.");
    expect(entered.text).toContain("Client: Verma Fresh Foods");
  });

  it("gives both dates when both are known", () => {
    const both = dispatchNotificationEmail({ ...quote, deliveryDate: "2026-10-14" }, context, ADMIN_URL);
    expect(both.text).toContain("Pickup: 12 Oct 2026");
    expect(both.text).toContain("Delivery: 14 Oct 2026");
    expect(email.text).not.toContain("Delivery:");
  });

  it("names the promo code and whose it is, when one was given", () => {
    expect(email.text).not.toContain("Promo code:");
    const credited = dispatchNotificationEmail({ ...quote, promoCode: "PRIYA (Priya Sharma)" }, context, ADMIN_URL);
    expect(credited.text).toContain("Promo code: PRIYA (Priya Sharma)");
    expect(credited.html).toContain("PRIYA (Priya Sharma)");
  });

  it("keeps line breaks in the customer's notes", () => {
    expect(email.html).toContain("Ice cream, 600 cartons.<br>Loading after 6 PM.");
  });

  it("says how to reach a customer who left no email", () => {
    const withoutEmail = dispatchNotificationEmail({ ...quote, email: null }, context, ADMIN_URL);
    expect(withoutEmail.text).not.toContain("Email:");
    expect(withoutEmail.text).toContain("did not leave an email address");
  });

  it("escapes anything the customer typed", () => {
    const hostile = dispatchNotificationEmail(
      {
        ...quote,
        contactName: '<img src=x onerror="alert(1)">',
        notes: "</td><script>alert(2)</script>",
      },
      context,
      ADMIN_URL,
    );
    expect(hostile.html).not.toContain("<img");
    expect(hostile.html).not.toContain("<script");
    expect(hostile.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("dispatchNotificationEmail for a dedicated booking", () => {
  const email = dispatchNotificationEmail(dedicated, context, ADMIN_URL);

  it("says dedicated where the weight would be", () => {
    expect(email.subject).toBe("New booking BR-7K3Q9F: Ludhiana to Mumbai, dedicated, frozen");
    expect(email.subject).not.toContain("kg");
    expect(email.text).toContain("New dedicated booking BR-7K3Q9F");
  });

  it("says who booked it, for which client, and that it is already booked", () => {
    expect(email.text).toContain(
      "Priya Sharma (staff) booked a dedicated truck for Verma Fresh Foods. It is booked (Quoted) already and waiting for a truck.",
    );
    expect(email.text).toContain("Client: Verma Fresh Foods");
  });

  it("describes the load in words, with no weight and no suggested vehicle", () => {
    expect(email.text).toContain("Booking: Dedicated truck");
    expect(email.text).toContain("Load details: 32 ft, 14 pallets of ice cream");
    expect(email.text).toContain("Delivery: 14 Oct 2026");
    expect(email.text).not.toContain("Weight:");
    expect(email.text).not.toContain("Suggested vehicle");
    expect(email.text).not.toContain("null");
  });

  it("manages without load details", () => {
    const bare = dispatchNotificationEmail({ ...dedicated, loadDescription: null }, context, ADMIN_URL);
    expect(bare.text).toContain("Booking: Dedicated truck");
    expect(bare.text).not.toContain("Load details");
  });

  it("opens the panel, not the client's portal", () => {
    expect(email.text).toContain(`Open request: ${ADMIN_URL}`);
    expect(email.text).not.toContain(PORTAL_URL);
  });
});

describe("customerConfirmationEmail", () => {
  const email = customerConfirmationEmail(quote, context);

  it("confirms the reference and what happens next", () => {
    expect(email.subject).toBe("We received your quote request BR-7K3Q9F");
    expect(email.text).toContain("Reference: BR-7K3Q9F");
    expect(email.text).toContain("within 30 minutes");
    expect(email.text).toContain("98710 94268");
    expect(email.text).toContain("Mon to Sat, 8:00 AM to 8:00 PM");
  });

  it("repeats the load with whichever dates were given", () => {
    expect(email.text).toContain("Weight: 12,500 kg");
    expect(email.text).toContain("Pickup: 12 Oct 2026");
    expect(email.text).not.toContain("Delivery:");

    const deliveryOnly = customerConfirmationEmail({ ...quote, pickupDate: null, deliveryDate: "2026-10-14" }, context);
    expect(deliveryOnly.text).toContain("Delivery: 14 Oct 2026");
    expect(deliveryOnly.text).not.toContain("Pickup:");
  });

  it("uses the business name the admin set", () => {
    const renamed = customerConfirmationEmail(quote, {
      ...context,
      business: { ...DEFAULT_BUSINESS, name: "Arctic Lines" },
    });
    expect(renamed.html).toContain("Arctic Lines");
  });

  it("does not expose the admin panel or repeat the customer's own contact details", () => {
    expect(email.html).not.toContain("/desk");
    expect(email.text).not.toContain("asha@example.com");
  });

  it("gives a registered client a button to the request in their portal", () => {
    expect(email.text).not.toContain("Open in your portal");
    const forClient = customerConfirmationEmail({ ...quote, portalUrl: PORTAL_URL }, context);
    expect(forClient.text).toContain(`Open in your portal: ${PORTAL_URL}`);
    expect(forClient.html).toContain(`href="${PORTAL_URL}"`);
  });
});

describe("WhatsApp messages", () => {
  it("lets a customer open a chat that already names their request", () => {
    expect(customerWhatsappMessage(quote, labels)).toBe(
      "Hello, I sent quote request BR-7K3Q9F on your website (Ludhiana to Mumbai, 12,500 kg frozen).",
    );
  });

  it("includes the quote once dispatch has entered one", () => {
    const base = { ...quote, quotedAmount: null };
    expect(dispatchWhatsappMessage(base, "Bharat Reefer", labels)).toBe(
      "Hello Asha Verma, this is Bharat Reefer about your quote request BR-7K3Q9F (Ludhiana to Mumbai, 12,500 kg frozen).",
    );
    expect(dispatchWhatsappMessage({ ...base, quotedAmount: 148_500 }, "Bharat Reefer", labels)).toContain(
      "Our quote for this load is ₹1,48,500.",
    );
  });

  it("describes a dedicated booking in words, with no weight and no price", () => {
    expect(dispatchWhatsappMessage({ ...dedicated, quotedAmount: null }, "Bharat Reefer", labels)).toBe(
      "Hello Asha Verma, this is Bharat Reefer about your booking BR-7K3Q9F (Ludhiana to Mumbai, dedicated frozen truck, 32 ft, 14 pallets of ice cream).",
    );
    expect(
      dispatchWhatsappMessage({ ...dedicated, loadDescription: null, quotedAmount: null }, "Bharat Reefer", labels),
    ).toBe("Hello Asha Verma, this is Bharat Reefer about your booking BR-7K3Q9F (Ludhiana to Mumbai, dedicated frozen truck).");
  });

  it("builds a wa.me link with the number and an encoded message", () => {
    expect(whatsappLink("+91 98710 94268", "Hello & welcome")).toBe(
      "https://wa.me/919871094268?text=Hello%20%26%20welcome",
    );
  });
});

describe("customerQuoteEmail", () => {
  const priced = { ...quote, companyName: "Verma Fresh Foods", quotedAmount: 48_500 };
  const email = customerQuoteEmail(priced, context, EARLIER);

  it("leads with the price and the route", () => {
    expect(email.subject).toBe("Your quote BR-7K3Q9F: ₹48,500, Ludhiana to Mumbai");
  });

  it("gives the whole booking: price, pickup, load and what happens next", () => {
    expect(email.text).toContain("Hello Asha Verma (Verma Fresh Foods), your load is booked at the price below for pickup on 12 Oct 2026.");
    expect(email.text).toContain("Quote: ₹48,500");
    expect(email.text).toContain("Pickup: 12 Oct 2026");
    expect(email.text).toContain("Weight: 12,500 kg");
    expect(email.text).toContain("the truck and driver the day before pickup");
  });

  it("names both dates when both are agreed", () => {
    const both = customerQuoteEmail({ ...priced, deliveryDate: "2026-10-14" }, context, EARLIER);
    expect(both.text).toContain("booked at the price below for pickup on 12 Oct 2026 and delivery on 14 Oct 2026.");
    expect(both.text).toContain("Delivery: 14 Oct 2026");
    expect(both.text).toContain("the day before pickup.");
  });

  it("goes by the delivery date when that is the only one", () => {
    const deliveryOnly = customerQuoteEmail({ ...priced, pickupDate: null, deliveryDate: "2026-10-14" }, context, EARLIER);
    expect(deliveryOnly.text).toContain("booked at the price below for delivery on 14 Oct 2026.");
    expect(deliveryOnly.text).toContain("We will email you the truck and driver the day before delivery.");
    expect(deliveryOnly.text).not.toContain("pickup");
  });

  it("promises the truck on allotment when the date is today", () => {
    const today = customerQuoteEmail({ ...priced, pickupDate: null, deliveryDate: "2026-10-14" }, context, "2026-10-14");
    expect(today.text).toContain("We will email you the truck and driver as soon as a truck is allotted.");
    expect(today.text).not.toContain("the day before");
  });

  it("counts from the next date still ahead once the pickup has passed", () => {
    const underWay = customerQuoteEmail({ ...priced, deliveryDate: "2026-10-16" }, context, "2026-10-13");
    expect(underWay.text).toContain("the truck and driver the day before delivery.");
  });

  it("promises nothing about the truck when every date has passed", () => {
    const late = customerQuoteEmail(priced, context, "2026-11-01");
    expect(late.text).toContain("your load is booked at the price below for pickup on 12 Oct 2026.");
    expect(late.text).not.toContain("We will email you the truck");
  });

  it("links a registered client to the request in their portal", () => {
    expect(email.text).not.toContain("Open in your portal");
    expect(customerQuoteEmail({ ...priced, portalUrl: PORTAL_URL }, context, EARLIER).text).toContain(
      `Open in your portal: ${PORTAL_URL}`,
    );
  });
});

describe("customerBookingEmail", () => {
  const email = customerBookingEmail(dedicated, context, EARLIER);

  it("says the booking is confirmed, by reference and route", () => {
    expect(email.subject).toBe("Your booking BR-7K3Q9F is confirmed: Ludhiana to Mumbai");
    expect(email.text.startsWith("Your booking is confirmed")).toBe(true);
    expect(email.text).toContain(
      "Hello Asha Verma (Verma Fresh Foods), your dedicated truck is booked for delivery on 14 Oct 2026. We will email you the truck and driver the day before delivery.",
    );
  });

  it("describes the load in words and shows no price", () => {
    expect(email.text).toContain("Reference: BR-7K3Q9F");
    expect(email.text).toContain("Booking: Dedicated truck");
    expect(email.text).toContain("Load details: 32 ft, 14 pallets of ice cream");
    expect(email.text).toContain("Delivery: 14 Oct 2026");
    expect(email.text).not.toContain("Quote:");
    expect(email.text).not.toContain("₹");
    expect(email.text).not.toContain("Weight:");
    expect(email.text).not.toContain("null");
  });

  it("opens the request in the client's portal, never the panel", () => {
    expect(email.text).toContain(`Open in your portal: ${PORTAL_URL}`);
    expect(email.html).not.toContain("/desk");
  });

  it("promises the truck on allotment when delivery is today or no date is set", () => {
    const today = customerBookingEmail(dedicated, context, "2026-10-14");
    expect(today.text).toContain(
      "your dedicated truck is booked for delivery on 14 Oct 2026. We will email you the truck and driver as soon as a truck is allotted.",
    );
    const undated = customerBookingEmail({ ...dedicated, deliveryDate: null }, context, EARLIER);
    expect(undated.text).toContain(
      "your dedicated truck is booked. We will email you the truck and driver as soon as a truck is allotted.",
    );
  });
});

describe("the vehicle", () => {
  it("is only a suggestion for dispatch, not something the customer is told before their truck is chosen", () => {
    expect(dispatchNotificationEmail(quote, context, ADMIN_URL).text).toContain("Suggested vehicle: 1 × 16 t, full load");
    expect(customerConfirmationEmail(quote, context).text).not.toContain("vehicle");
    expect(customerQuoteEmail({ ...quote, quotedAmount: 48_500 }, context, EARLIER).text).not.toMatch(/Vehicle:/);
  });
});
