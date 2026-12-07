import "server-only";
import { siteUrl } from "@/config/site";
import type { Prisma } from "@/generated/prisma/client";
import { PANEL_HOME } from "@/features/auth/cookie";
import { ROLE_LABELS } from "@/features/auth/roles";
import { clientRequestPath } from "@/features/clients/cookie";
import { quoteRecipients } from "@/features/clients/recipients";
import { getSiteContent } from "@/features/content/data";
import { toIsoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { sendEmail, type EmailOutcome } from "@/lib/email";
import { parseTruckPlan } from "@/lib/truck-plan";
import { recordNotification } from "./data";
import {
  customerBookingEmail,
  customerConfirmationEmail,
  customerQuoteEmail,
  dispatchNotificationEmail,
  type QuoteEmailData,
} from "./emails";

/**
 * Writes the result of one email to the request's timeline, naming everyone it went to:
 * "Quote emailed to a@x.in, b@x.in". Skipped sends leave no trace.
 */
async function log(quoteId: string, what: string, to: string[], outcome: EmailOutcome) {
  if (outcome.status === "skipped") return;
  const addresses = to.join(", ");
  if (outcome.status === "failed") {
    console.error(`[email] ${what} to ${addresses} failed: ${outcome.reason}`);
  }
  await recordNotification(
    quoteId,
    outcome.status === "sent" ? `${what} emailed to ${addresses}` : `${what} could not be emailed to ${addresses}`,
  );
}

const emailSelect = {
  id: true,
  reference: true,
  status: true,
  originCity: true,
  originState: true,
  destinationCity: true,
  destinationState: true,
  material: true,
  quantityKg: true,
  loadDescription: true,
  dedicated: true,
  loadType: true,
  truckPlan: true,
  pickupDate: true,
  deliveryDate: true,
  notes: true,
  contactName: true,
  companyName: true,
  phone: true,
  email: true,
  quotedAmount: true,
  promoCode: true,
  viaPortal: true,
  clientId: true,
  client: { select: { companyName: true, disabledAt: true } },
  createdBy: { select: { name: true, role: true } },
  referrer: { select: { name: true } },
} satisfies Prisma.QuoteRequestSelect;

type StoredQuote = Prisma.QuoteRequestGetPayload<{ select: typeof emailSelect }>;

/** What the emails say about a request, from the request as it is stored. */
function emailData(quote: StoredQuote): QuoteEmailData {
  return {
    reference: quote.reference,
    originCity: quote.originCity,
    originState: quote.originState,
    destinationCity: quote.destinationCity,
    destinationState: quote.destinationState,
    material: quote.material,
    quantityKg: quote.quantityKg,
    loadDescription: quote.loadDescription,
    dedicated: quote.dedicated,
    loadType: quote.loadType,
    trucks: parseTruckPlan(quote.truckPlan),
    pickupDate: quote.pickupDate ? toIsoDate(quote.pickupDate) : null,
    deliveryDate: quote.deliveryDate ? toIsoDate(quote.deliveryDate) : null,
    notes: quote.notes,
    contactName: quote.contactName,
    companyName: quote.companyName,
    phone: quote.phone,
    email: quote.email,
    ...(quote.createdBy
      ? { createdBy: `${quote.createdBy.name} (${ROLE_LABELS[quote.createdBy.role].toLowerCase()})` }
      : {}),
    ...(quote.promoCode && quote.referrer ? { promoCode: `${quote.promoCode} (${quote.referrer.name})` } : {}),
    clientCompany: quote.client?.companyName ?? null,
    viaPortal: quote.viaPortal,
    // A switched-off client still gets the emails about their loads, but cannot sign in, so
    // the button to the portal is left off theirs.
    ...(quote.client && !quote.client.disabledAt ? { portalUrl: `${siteUrl}${clientRequestPath(quote.id)}` } : {}),
  };
}

/**
 * A request as the emails need it, with everyone its customer emails go to: every address of
 * its client, or its own address. Read from the database rather than handed in, so each email
 * says what was actually stored. Null when the request no longer exists.
 */
async function loadForEmail(quoteId: string) {
  const quote = await db().quoteRequest.findUnique({ where: { id: quoteId }, select: emailSelect });
  if (!quote) return null;
  return { quote, data: emailData(quote), recipients: await quoteRecipients(quote) };
}

/**
 * Emails dispatch about a new request, and the customer too (unless `confirmToCustomer` is
 * false: a team member entering a request can leave that out). The customer's email is the
 * "we received your request" confirmation, or for a dedicated booking, which is booked from
 * the start, the booking confirmation; it goes to every address of the request's client in
 * one send. Runs after the confirmation screen is already showing, and never throws, so a
 * mail problem cannot affect the request itself.
 */
export async function notifyNewQuoteRequest(
  quoteId: string,
  { confirmToCustomer = true }: { confirmToCustomer?: boolean } = {},
): Promise<void> {
  try {
    const [loaded, { business, bands }] = await Promise.all([loadForEmail(quoteId), getSiteContent()]);
    if (!loaded) return;
    const { data, recipients } = loaded;
    const context = { business, bands };
    const dispatchAddress = business.alertEmail ?? business.email;
    const panelUrl = `${siteUrl}${PANEL_HOME}/quotes/${quoteId}`;
    const toCustomer = confirmToCustomer && recipients.length > 0;

    const [alert, confirmation] = await Promise.all([
      sendEmail({
        to: dispatchAddress,
        replyTo: data.email ?? recipients[0],
        ...dispatchNotificationEmail(data, context, panelUrl),
      }),
      toCustomer
        ? sendEmail({
            to: recipients,
            replyTo: dispatchAddress,
            ...(data.dedicated ? customerBookingEmail(data, context) : customerConfirmationEmail(data, context)),
          })
        : null,
    ]);

    await log(quoteId, "New-request alert", [dispatchAddress], alert);
    if (confirmation) await log(quoteId, data.dedicated ? "Booking confirmation" : "Confirmation", recipients, confirmation);
  } catch (error) {
    console.error("[email] Could not send notifications for a quote request", error);
  }
}

/**
 * Emails the customer when a request becomes Quoted (booked): their quote, or for a dedicated
 * booking, which has no price, the booking confirmation. Goes to every address of the
 * request's client in one send. Runs after the panel has saved, and never throws: the
 * timeline records whether it went.
 */
export async function notifyQuoted(quoteId: string): Promise<void> {
  try {
    const [loaded, { business, bands }] = await Promise.all([loadForEmail(quoteId), getSiteContent()]);
    if (!loaded || loaded.quote.status !== "QUOTED" || loaded.recipients.length === 0) return;
    const { quote, data, recipients } = loaded;
    const context = { business, bands };
    const replyTo = business.alertEmail ?? business.email;

    if (quote.dedicated) {
      const outcome = await sendEmail({ to: recipients, replyTo, ...customerBookingEmail(data, context) });
      await log(quoteId, "Booking confirmation", recipients, outcome);
      return;
    }
    // Quoted always has a price; a request that somehow lacks one has no quote to send.
    if (quote.quotedAmount === null) return;
    const outcome = await sendEmail({
      to: recipients,
      replyTo,
      ...customerQuoteEmail({ ...data, quotedAmount: quote.quotedAmount }, context),
    });
    await log(quoteId, "Quote", recipients, outcome);
  } catch (error) {
    console.error("[email] Could not send the quote for a request", error);
  }
}
