"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { findActiveClientIdByEmail } from "@/features/clients/recipients";
import { getSiteContent } from "@/features/content/data";
import { formatIndianMobile } from "@/lib/phone";
import { clientIp, hashIp } from "@/lib/request";
import { generateReference } from "@/lib/reference";
import { planTrucks } from "@/lib/truck-plan";
import { countQuoteRequestsFrom, createQuoteRequest, findReferrer } from "./data";
import { notifyNewQuoteRequest } from "./notify";
import { UNKNOWN_PROMO_CODE, createQuoteRequestSchema, readQuoteForm, toFieldErrors } from "./schema";
import { quoteConfirmation, type QuoteFormState } from "./state";

/** Requests accepted from one IP address inside the window before we ask them to call instead. */
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

/** Hidden field real visitors never fill in. */
const HONEYPOT_FIELD = "website";

export async function submitQuoteRequest(formData: FormData): Promise<QuoteFormState> {
  const { fleet, business } = await getSiteContent();
  const callUs = `Please call us on ${formatIndianMobile(business.phone)}.`;

  // Never dedicated: only the team books those, from the desk.
  const parsed = createQuoteRequestSchema(fleet).safeParse(readQuoteForm(formData));
  if (!parsed.success) {
    return {
      status: "error",
      message: "Please check the highlighted fields.",
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const input = parsed.data;
  const plan = planTrucks(input.quantityKg, fleet);
  if (!plan) {
    return { status: "error", fieldErrors: { quantityKg: "Enter the weight in kilograms" } };
  }

  // Bots that fill every field get a normal-looking confirmation and nothing is stored.
  if (formData.get(HONEYPOT_FIELD)) {
    return { status: "success", confirmation: quoteConfirmation(generateReference(), input, plan) };
  }

  try {
    // The request is credited to the team member whose code it is. An unknown code is pointed
    // out rather than dropped, so the customer can correct it or leave it out.
    const referrer = input.promoCode ? await findReferrer(input.promoCode) : null;
    if (input.promoCode && !referrer) {
      return { status: "error", message: "Please check the highlighted fields.", fieldErrors: { promoCode: UNKNOWN_PROMO_CODE } };
    }

    const requestHeaders = await headers();
    const ip = clientIp(requestHeaders);
    const ipHash = ip ? hashIp(ip) : null;

    // A request sent from one of a registered client's addresses is filed under that client:
    // it shows in their portal and its emails go to all their addresses. The visitor is told
    // nothing about it, so the form does not reveal whose address is a client's.
    const [recent, clientId] = await Promise.all([
      ipHash ? countQuoteRequestsFrom(ipHash, new Date(Date.now() - RATE_LIMIT_WINDOW_MS)) : 0,
      findActiveClientIdByEmail(input.email),
    ]);
    if (recent >= RATE_LIMIT_MAX) {
      return {
        status: "error",
        message: `We have received several requests from you in the last hour. ${callUs}`,
      };
    }

    const { id, reference } = await createQuoteRequest(input, plan, {
      ipHash,
      userAgent: requestHeaders.get("user-agent")?.slice(0, 400) ?? null,
      referrer,
      clientId,
      clientMatchedByEmail: clientId !== null,
    });

    // Emails go out once the customer already has their confirmation screen.
    after(() => notifyNewQuoteRequest(id));

    return { status: "success", confirmation: quoteConfirmation(reference, input, plan) };
  } catch (error) {
    console.error("Failed to store quote request", error);
    return {
      status: "error",
      message: `We could not send your request just now. ${callUs}`,
    };
  }
}
