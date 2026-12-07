"use server";

import { after } from "next/server";
import { refreshAdminData } from "@/features/auth/refresh-admin";
import { quoteRecipients } from "@/features/clients/recipients";
import { getSiteContent } from "@/features/content/data";
import { sendDueTruckNotices } from "@/features/fleet/notices";
import { isIsoDate } from "@/lib/dates";
import { formatInr } from "@/lib/format";
import { planTrucks, type TruckPlan } from "@/lib/truck-plan";
import {
  addQuoteNote,
  createQuoteRequestForCustomer,
  setQuoteClient,
  setQuoteReferrer,
  updateQuoteRequest,
  type QuoteUpdate,
} from "./admin";
import { notifyNewQuoteRequest, notifyQuoted } from "./notify";
import { findReferrer } from "./data";
import {
  CHOOSE_CLIENT_FIRST,
  CLIENT_FIELD,
  DEDICATED_FIELD,
  DELIVERY_BEFORE_PICKUP,
  EMAIL_CUSTOMER_FIELD,
  UNKNOWN_PROMO_CODE,
  createQuoteRequestSchema,
  readQuoteForm,
  toFieldErrors,
  type QuoteFieldErrors,
} from "./schema";
import { isQuoteStatus, quotedRequirementsMessage } from "./status";

export type AdminFormState = {
  error?: string;
  success?: string;
};

/** The desk form's own field, beside the quote form's: which registered client the request is for. */
export type NewRequestFieldErrors = QuoteFieldErrors & { clientId?: string };

export type NewRequestState =
  | { status: "idle" }
  | { status: "error"; message?: string; fieldErrors?: NewRequestFieldErrors }
  | {
      status: "success";
      id: string;
      reference: string;
      contactName: string;
      /** A dedicated booking: it is booked (Quoted) already, not waiting as New. */
      dedicated: boolean;
      /** The registered client it was filed under, by company name. Null for a walk-in or caller. */
      clientCompany: string | null;
      /**
       * Where the customer's email is going: every address of the client, and the one on the
       * request. Empty when the box was not ticked. It is sent just after this arrives, so
       * "is on its way to", not "was delivered to".
       */
      emailTo: string[];
    };

const CHECK_FIELDS = "Check the highlighted fields.";

/**
 * Enters a request for a customer who called, messaged or walked in, optionally for a
 * registered client (`clientId`). Validated with the website form's rules, then handled like
 * any other request: it starts as New, and dispatch is alerted with the name of whoever
 * entered it.
 *
 * With `dedicated` it books whole trucks for that client instead: no weight and no price, a
 * few words about the load, and it is Quoted (booked) at once, waiting for a truck. The
 * customer then gets the booking confirmation rather than "we received your request", and
 * never both.
 */
export async function createRequestForCustomer(formData: FormData): Promise<NewRequestState> {
  const { fleet } = await getSiteContent();
  const dedicated = formData.get(DEDICATED_FIELD) === "on";
  const rawClient = formData.get(CLIENT_FIELD);
  const clientId = typeof rawClient === "string" && rawClient !== "" ? rawClient : null;

  const parsed = createQuoteRequestSchema(fleet, { dedicated }).safeParse(readQuoteForm(formData));
  const fieldErrors: NewRequestFieldErrors = parsed.success ? {} : toFieldErrors(parsed.error);
  // A dedicated truck is only booked for a registered client.
  if (dedicated && !clientId) fieldErrors.clientId = CHOOSE_CLIENT_FIRST;
  if (!parsed.success || Object.keys(fieldErrors).length > 0) {
    return { status: "error", message: CHECK_FIELDS, fieldErrors };
  }

  const input = parsed.data;
  let plan: TruckPlan | null = null;
  if (!dedicated) {
    plan = input.quantityKg === undefined ? null : planTrucks(input.quantityKg, fleet);
    if (!plan) return { status: "error", fieldErrors: { quantityKg: "Enter the weight in kilograms" } };
  }

  const referrer = input.promoCode ? await findReferrer(input.promoCode) : null;
  if (input.promoCode && !referrer) {
    return { status: "error", message: CHECK_FIELDS, fieldErrors: { promoCode: UNKNOWN_PROMO_CODE } };
  }

  // Checks the session, then the client, before anything is stored.
  const created = await createQuoteRequestForCustomer(input, plan, { referrer, clientId, dedicated });
  if (created.result === "no-client") {
    return {
      status: "error",
      message: CHECK_FIELDS,
      fieldErrors: { clientId: "This client no longer exists or has been switched off. Choose another" },
    };
  }
  const { id, reference, client } = created;

  // One email to the customer at most: `notifyNewQuoteRequest` sends a dedicated booking its
  // confirmation in place of the usual one, and nothing here sends the quote email.
  const confirmToCustomer = formData.get(EMAIL_CUSTOMER_FIELD) === "on";
  after(() => notifyNewQuoteRequest(id, { confirmToCustomer }));

  let emailTo: string[] = [];
  if (confirmToCustomer) {
    try {
      emailTo = await quoteRecipients({ email: input.email, clientId: client?.id ?? null });
    } catch (error) {
      // Only what the success screen says: the request is stored and the email still goes.
      console.error("Could not read who a new request's email goes to", error);
    }
  }

  refreshAdminData();
  return {
    status: "success",
    id,
    reference,
    contactName: input.contactName,
    dedicated,
    clientCompany: client?.companyName ?? null,
    emailTo,
  };
}

/** Largest quote the panel accepts, to catch slips like an extra zero or a pasted phone number. */
const MAX_QUOTE_INR = 10_000_000;
const MAX_NOTE_LENGTH = 2000;

const GONE = "This request no longer exists.";

/**
 * Saves a change of stage, price or dates. A request that has just become Quoted gets its
 * quote emailed to the customer (a dedicated booking, its confirmation); a truck already
 * allotted is announced if the date is near. Both run after the response, so a mail problem
 * cannot hold up the panel.
 */
async function applyUpdate(id: string, update: QuoteUpdate): Promise<AdminFormState> {
  const outcome = await updateQuoteRequest(id, update);
  if (outcome.result === "not-found") return { error: GONE };
  if (outcome.result === "needs-quote") return { error: quotedRequirementsMessage(outcome.missing) };
  if (outcome.result === "dates-out-of-order") return { error: `${DELIVERY_BEFORE_PICKUP}.` };
  if (outcome.result === "unchanged") return { success: "Nothing to save." };
  after(async () => {
    if (outcome.quoted) await notifyQuoted(id);
    await sendDueTruckNotices({ quoteId: id });
  });
  refreshAdminData();
  if (!outcome.quoted) return { success: "Saved." };
  return {
    success: outcome.dedicated
      ? "Saved. The booking confirmation is emailed to the customer."
      : "Saved. The quote is emailed to the customer.",
  };
}

function isQuoteId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= 64;
}

/**
 * Reads a date field of the Status and quote form. A field the form did not send at all is
 * left as saved (`undefined`); one sent empty clears the date (`null`); anything that is not a
 * calendar date is `"invalid"`.
 */
function readDate(formData: FormData, field: string): string | null | undefined | "invalid" {
  const raw = formData.get(field);
  if (raw === null) return undefined;
  const value = String(raw).trim();
  if (value === "") return null;
  return isIsoDate(value) ? value : "invalid";
}

export async function saveQuoteUpdate(id: string, formData: FormData): Promise<AdminFormState> {
  if (!isQuoteId(id)) return { error: GONE };
  const status = formData.get("status");
  if (!isQuoteStatus(status)) return { error: "Choose a status." };

  // Left out of the form (a dedicated booking has no price field), the saved price stays.
  let quotedAmount: number | null | undefined;
  const sentAmount = formData.get("quotedAmount");
  if (sentAmount !== null) {
    const rawAmount = String(sentAmount).replace(/[₹,\s]/g, "");
    quotedAmount = null;
    if (rawAmount !== "") {
      if (!/^\d{1,9}$/.test(rawAmount)) {
        return { error: "Enter the quote in whole rupees, for example 48500." };
      }
      quotedAmount = Number(rawAmount);
      if (quotedAmount < 1 || quotedAmount > MAX_QUOTE_INR) {
        return { error: `Enter a quote between ₹1 and ${formatInr(MAX_QUOTE_INR)}.` };
      }
    }
  }

  const pickupDate = readDate(formData, "pickupDate");
  if (pickupDate === "invalid") return { error: "Enter the pickup date." };
  const deliveryDate = readDate(formData, "deliveryDate");
  if (deliveryDate === "invalid") return { error: "Enter the delivery date." };

  return applyUpdate(id, { status, quotedAmount, pickupDate, deliveryDate });
}

export async function saveQuoteNote(id: string, formData: FormData): Promise<AdminFormState> {
  if (!isQuoteId(id)) return { error: GONE };
  // Browsers submit textarea line breaks as CRLF; store plain newlines.
  const body = String(formData.get("note") ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!body) return { error: "Write a note first." };
  if (body.length > MAX_NOTE_LENGTH) {
    return { error: `Keep notes under ${MAX_NOTE_LENGTH.toLocaleString("en-IN")} characters.` };
  }

  if (!(await addQuoteNote(id, body))) return { error: GONE };

  refreshAdminData();
  return { success: "Note added." };
}

/** Credits a request to a team member, or to nobody. Admins only, checked in `setQuoteReferrer`. */
export async function saveQuoteReferrer(id: string, formData: FormData): Promise<AdminFormState> {
  if (!isQuoteId(id)) return { error: GONE };
  const raw = formData.get("referrerId");
  const referrerId = typeof raw === "string" && raw !== "" ? raw : null;
  if (referrerId !== null && referrerId.length > 64) return { error: "Choose a team member." };

  const outcome = await setQuoteReferrer(id, referrerId);
  if (outcome === "not-found") return { error: GONE };
  if (outcome === "no-member") return { error: "That team member no longer exists." };
  if (outcome === "unchanged") return { success: "Nothing to save." };

  refreshAdminData();
  return { success: "Saved." };
}

/**
 * Files a request under a registered client (`clientId`), moves it to another, or with an
 * empty `clientId` unlinks it. Admins only, checked in `setQuoteClient`.
 */
export async function saveQuoteClient(id: string, formData: FormData): Promise<AdminFormState> {
  if (!isQuoteId(id)) return { error: GONE };
  const raw = formData.get("clientId");
  const clientId = typeof raw === "string" && raw !== "" ? raw : null;
  if (clientId !== null && clientId.length > 64) return { error: "Choose a client." };

  const outcome = await setQuoteClient(id, clientId);
  if (outcome === "not-found") return { error: GONE };
  if (outcome === "no-client") return { error: "That client no longer exists or has been switched off." };
  if (outcome === "dedicated-needs-client") {
    return { error: "A dedicated booking always belongs to a client. Move it to another client instead." };
  }
  if (outcome === "unchanged") return { success: "Nothing to save." };

  refreshAdminData();
  return {
    success: clientId
      ? "Saved. The client sees this request in their portal, and its emails go to all their addresses."
      : "Saved. The request no longer belongs to a client.",
  };
}

/**
 * A date handed to `moveQuoteStage`. Left out (or empty, as an untouched date input is) the
 * saved date stays; otherwise it has to be a calendar date.
 */
function optionalDate(value: unknown): string | undefined | "invalid" {
  if (value === undefined || value === null || value === "") return undefined;
  return typeof value === "string" && isIsoDate(value) ? value : "invalid";
}

/**
 * Moves a request to another stage from the pipeline board, optionally setting the price and
 * the dates in the same step (moving to Quoted needs the price and one of the dates, unless
 * the request is a dedicated booking). Left out, the saved ones stay.
 */
export async function moveQuoteStage(
  id: string,
  status: string,
  quotedAmount?: number,
  pickupDate?: string,
  deliveryDate?: string,
): Promise<AdminFormState> {
  if (!isQuoteId(id)) return { error: GONE };
  if (!isQuoteStatus(status)) return { error: "Choose a status." };
  if (
    quotedAmount !== undefined &&
    quotedAmount !== null &&
    !(Number.isInteger(quotedAmount) && quotedAmount >= 1 && quotedAmount <= MAX_QUOTE_INR)
  ) {
    return { error: `Enter a quote between ₹1 and ${formatInr(MAX_QUOTE_INR)}.` };
  }
  const pickup = optionalDate(pickupDate);
  if (pickup === "invalid") return { error: "Enter the pickup date." };
  const delivery = optionalDate(deliveryDate);
  if (delivery === "invalid") return { error: "Enter the delivery date." };

  const result = await applyUpdate(id, {
    status,
    quotedAmount: quotedAmount ?? undefined,
    pickupDate: pickup,
    deliveryDate: delivery,
  });
  return result.success === "Nothing to save." ? { success: "Saved." } : result;
}

/** Most requests one bulk change touches. */
const MAX_BULK = 200;

/** Moves several requests to one stage, as if each were moved on its own (timeline, trucks). */
export async function bulkMoveQuoteStage(ids: string[], status: string): Promise<AdminFormState> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BULK) return { error: "Choose the requests first." };
  if (!ids.every(isQuoteId)) return { error: GONE };
  if (!isQuoteStatus(status)) return { error: "Choose a status." };

  let moved = 0;
  let unquoted = 0;
  const quoted: string[] = [];
  for (const id of ids) {
    const outcome = await updateQuoteRequest(id, { status });
    if (outcome.result === "updated") {
      moved += 1;
      if (outcome.quoted) quoted.push(id);
    } else if (outcome.result === "needs-quote") {
      unquoted += 1;
    }
  }
  if (quoted.length > 0) after(() => Promise.all(quoted.map((id) => notifyQuoted(id))));
  if (moved > 0) refreshAdminData();
  // Quoted means booked: requests without a price and a date are left where they are.
  const skipped =
    unquoted === 0 ? "" : ` ${unquoted} ${unquoted === 1 ? "needs" : "need"} a quote and a pickup or delivery date first.`;
  if (moved === 0) return unquoted > 0 ? { error: `Nothing moved.${skipped}` } : { success: "Nothing to change." };
  return { success: `${moved} ${moved === 1 ? "request" : "requests"} moved.${skipped}` };
}
