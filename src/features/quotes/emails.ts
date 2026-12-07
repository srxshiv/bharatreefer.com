import type { MaterialId, TemperatureBandInfo } from "@/config/materials";
import type { BusinessInfo } from "@/config/site";
import { dateInIndia, formatIsoDate } from "@/lib/dates";
import { renderEmail, type EmailRow, type RenderedEmail } from "@/lib/email-layout";
import { DEDICATED_LABEL, LOAD_TYPE_LABELS, formatInr, formatLoadSize, formatTrucks } from "@/lib/format";
import { formatHours } from "@/lib/hours";
import { formatIndianMobile } from "@/lib/phone";
import type { LoadTypeId, TruckAllocation } from "@/lib/truck-plan";

/** Everything the notification emails say about a quote request. */
export type QuoteEmailData = {
  reference: string;
  originCity: string;
  originState: string;
  destinationCity: string;
  destinationState: string;
  material: MaterialId;
  /** The load's weight. Null on a dedicated booking, which has none. */
  quantityKg: number | null;
  /** What a dedicated booking carries, in words, when the team wrote it down. */
  loadDescription: string | null;
  /** Whole trucks for a registered client, booked from the start, with no weight and no price. */
  dedicated: boolean;
  loadType: LoadTypeId;
  /** The form's suggestion. Empty for a dedicated booking. */
  trucks: TruckAllocation[];
  /** "YYYY-MM-DD" */
  pickupDate: string | null;
  /** "YYYY-MM-DD" */
  deliveryDate: string | null;
  notes: string | null;
  contactName: string;
  companyName?: string | null;
  /** E.164 */
  phone: string;
  email: string | null;
  /** Who entered it for the customer, e.g. "Priya Sharma (staff)". Left out for website and portal requests. */
  createdBy?: string;
  /** The promo code given and whose it is, e.g. "PRIYA (Priya Sharma)". */
  promoCode?: string;
  /** The registered client the request is filed under, by company name. */
  clientCompany?: string | null;
  /** The client sent it from their portal. */
  viaPortal?: boolean;
  /**
   * The request in the client's portal. Set when it belongs to a client who can sign in; it
   * becomes the button on the customer's emails ("Open in your portal").
   */
  portalUrl?: string;
};

/** The business details the emails mention. */
export type EmailContext = {
  business: BusinessInfo;
  bands: Record<MaterialId, TemperatureBandInfo>;
};

function vehicle(quote: QuoteEmailData): string {
  return `${formatTrucks(quote.trucks)}, ${LOAD_TYPE_LABELS[quote.loadType].toLowerCase()}`;
}

/**
 * How big the load is. A dedicated booking has no weight: the row says what it is, and a
 * second one carries whatever the team wrote about the load.
 */
function sizeRows(quote: QuoteEmailData): EmailRow[] {
  if (!quote.dedicated) return [{ label: "Weight", value: formatLoadSize(quote) }];
  return [
    { label: "Booking", value: DEDICATED_LABEL },
    ...(quote.loadDescription ? [{ label: "Load details", value: quote.loadDescription }] : []),
  ];
}

/**
 * The load as the emails describe it. The truck plan is only the form's suggestion, so only
 * dispatch sees it (`suggestedVehicle`); customers learn their truck once it is allotted.
 */
function loadRows(quote: QuoteEmailData, context: EmailContext, { suggestedVehicle = false } = {}): EmailRow[] {
  const band = context.bands[quote.material];
  return [
    { label: "From", value: `${quote.originCity}, ${quote.originState}` },
    { label: "To", value: `${quote.destinationCity}, ${quote.destinationState}` },
    { label: "Cargo", value: `${band.label} (${band.range})` },
    ...sizeRows(quote),
    ...(suggestedVehicle && quote.trucks.length > 0 ? [{ label: "Suggested vehicle", value: vehicle(quote) }] : []),
    ...(quote.pickupDate ? [{ label: "Pickup", value: formatIsoDate(quote.pickupDate) }] : []),
    ...(quote.deliveryDate ? [{ label: "Delivery", value: formatIsoDate(quote.deliveryDate) }] : []),
    ...(quote.notes ? [{ label: "Notes", value: quote.notes }] : []),
  ];
}

/** "Asha Verma (Verma Fresh Foods)", or just the name when no company was given. */
function greeting(quote: QuoteEmailData): string {
  return quote.companyName ? `${quote.contactName} (${quote.companyName})` : quote.contactName;
}

/** " for pickup on 12 Oct 2026 and delivery on 14 Oct 2026", with whichever dates are known. */
function forDates(quote: QuoteEmailData): string {
  const parts = [
    ...(quote.pickupDate ? [`pickup on ${formatIsoDate(quote.pickupDate)}`] : []),
    ...(quote.deliveryDate ? [`delivery on ${formatIsoDate(quote.deliveryDate)}`] : []),
  ];
  return parts.length > 0 ? ` for ${parts.join(" and ")}` : "";
}

/**
 * The sentence promising the truck's details, worded to match when that email really goes
 * (see `sendDueTruckNotices`): the day before the first date still ahead, or the moment a
 * truck is allotted when that date is today or no date is known. When every date has already
 * passed no such email is sent, so nothing is promised. `today` is the date in India.
 */
function truckFollows(quote: QuoteEmailData, today: string): string {
  const dates = [quote.pickupDate, quote.deliveryDate].filter((date): date is string => date !== null);
  const next = dates.filter((date) => date >= today).sort()[0];
  if (dates.length > 0 && !next) return "";
  if (!next || next === today) return " We will email you the truck and driver as soon as a truck is allotted.";
  return ` We will email you the truck and driver the day before ${next === quote.pickupDate ? "pickup" : "delivery"}.`;
}

/** A client's emails end with a button to the request in their portal. */
function portalAction(quote: QuoteEmailData): { action?: { label: string; url: string } } {
  return quote.portalUrl ? { action: { label: "Open in your portal", url: quote.portalUrl } } : {};
}

/** How dispatch's alert opens: who it is from, and how it reached us. */
function dispatchIntro(quote: QuoteEmailData): string {
  if (quote.dedicated) {
    return `${quote.createdBy ?? "A team member"} booked a dedicated truck for ${quote.clientCompany ?? quote.contactName}. It is booked (Quoted) already and waiting for a truck.`;
  }
  if (quote.createdBy) return `${quote.createdBy} entered this request for ${quote.contactName}.`;
  if (quote.viaPortal) {
    return `${quote.contactName}${quote.clientCompany ? ` of ${quote.clientCompany}` : ""} sent this request from the client portal.`;
  }
  return `${quote.contactName} asked for a quote from the website.`;
}

/** Tells dispatch a new request has arrived. `panelUrl` opens it in the panel. */
export function dispatchNotificationEmail(
  quote: QuoteEmailData,
  context: EmailContext,
  panelUrl: string,
): RenderedEmail {
  const band = context.bands[quote.material].label.toLowerCase();
  const route = `${quote.originCity} to ${quote.destinationCity}`;
  return renderEmail({
    brand: context.business.name,
    // A dedicated booking has no weight to lead with: the subject says "dedicated" in its place.
    subject: quote.dedicated
      ? `New booking ${quote.reference}: ${route}, dedicated, ${band}`
      : `New quote request ${quote.reference}: ${route}, ${formatLoadSize(quote)} ${band}`,
    heading: quote.dedicated ? `New dedicated booking ${quote.reference}` : `New quote request ${quote.reference}`,
    intro: dispatchIntro(quote),
    rows: [
      { label: "Customer", value: quote.contactName },
      ...(quote.companyName ? [{ label: "Company", value: quote.companyName }] : []),
      ...(quote.clientCompany ? [{ label: "Client", value: quote.clientCompany }] : []),
      { label: "Phone", value: `+91 ${formatIndianMobile(quote.phone)}` },
      ...(quote.email ? [{ label: "Email", value: quote.email }] : []),
      ...(quote.promoCode ? [{ label: "Promo code", value: quote.promoCode }] : []),
      ...loadRows(quote, context, { suggestedVehicle: true }),
    ],
    action: { label: "Open request", url: panelUrl },
    footer: quote.email
      ? "Reply to this email to write to the customer directly."
      : "The customer did not leave an email address. Call them on the number above.",
  });
}

/** Confirms to the customer that the request arrived and what happens next. */
export function customerConfirmationEmail(quote: QuoteEmailData, context: EmailContext): RenderedEmail {
  const { business } = context;
  return renderEmail({
    brand: business.name,
    subject: `We received your quote request ${quote.reference}`,
    heading: "Your quote request is with dispatch",
    intro: `Thank you, ${quote.contactName}. Our dispatch desk will contact you within ${business.responseTime} with a quote.`,
    rows: [{ label: "Reference", value: quote.reference }, ...loadRows(quote, context)],
    ...portalAction(quote),
    footer: `Need to change something, or in a hurry? Call ${formatIndianMobile(business.phone)} (${formatHours(business.hours)}) and quote your reference.`,
  });
}

/**
 * Sends the customer their quote once dispatch has agreed it (the request is Quoted, which
 * means booked): the price, the dates and everything about the load. The truck itself follows
 * in a second email. `today` (the date in India) only decides how that promise is worded.
 */
export function customerQuoteEmail(
  quote: QuoteEmailData & { quotedAmount: number },
  context: EmailContext,
  today: string = dateInIndia(),
): RenderedEmail {
  const { business } = context;
  return renderEmail({
    brand: business.name,
    subject: `Your quote ${quote.reference}: ${formatInr(quote.quotedAmount)}, ${quote.originCity} to ${quote.destinationCity}`,
    heading: `Your quote: ${formatInr(quote.quotedAmount)}`,
    intro: `Hello ${greeting(quote)}, your load is booked at the price below${forDates(quote)}.${truckFollows(quote, today)}`,
    rows: [
      { label: "Reference", value: quote.reference },
      { label: "Quote", value: formatInr(quote.quotedAmount) },
      ...loadRows(quote, context),
    ],
    ...portalAction(quote),
    footer: `Questions or a change of plan? Call ${formatIndianMobile(business.phone)} (${formatHours(business.hours)}) and quote your reference.`,
  });
}

/**
 * Tells a client their dedicated booking is confirmed: sent when the team enters it (it is
 * booked from the start), in place of both the "we received your request" and the quote
 * emails. It has no price, so none is shown. The truck follows in a second email.
 */
export function customerBookingEmail(
  quote: QuoteEmailData,
  context: EmailContext,
  today: string = dateInIndia(),
): RenderedEmail {
  const { business } = context;
  return renderEmail({
    brand: business.name,
    subject: `Your booking ${quote.reference} is confirmed: ${quote.originCity} to ${quote.destinationCity}`,
    heading: "Your booking is confirmed",
    intro: `Hello ${greeting(quote)}, your dedicated truck is booked${forDates(quote)}.${truckFollows(quote, today)}`,
    rows: [{ label: "Reference", value: quote.reference }, ...loadRows(quote, context)],
    ...portalAction(quote),
    footer: `Questions or a change of plan? Call ${formatIndianMobile(business.phone)} (${formatHours(business.hours)}) and quote your reference.`,
  });
}
