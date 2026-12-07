"use server";

import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { getClient, refreshClientData } from "@/features/clients/session";
import { getSiteContent } from "@/features/content/data";
import { notifyNewQuoteRequest } from "@/features/quotes/notify";
import { createQuoteRequestSchema, readQuoteForm, toFieldErrors, type QuoteFieldErrors } from "@/features/quotes/schema";
import { quoteConfirmation, type QuoteConfirmation } from "@/features/quotes/state";
import { formatIndianMobile } from "@/lib/phone";
import { clientIp, hashIp } from "@/lib/request";
import { planTrucks } from "@/lib/truck-plan";
import { PORTAL_REQUEST_LIMIT, createPortalRequest } from "./data";

// What a signed-in client can do from the portal beyond their own account: send a request.
// A public endpoint like every Server Action: it takes who is asking from the session, never
// from the form, and validates everything it is sent.

export type PortalRequestState =
  | { status: "idle" }
  | {
      status: "error";
      message?: string;
      fieldErrors?: QuoteFieldErrors;
      /** The session ran out: the form offers to sign in again and keeps what was typed. */
      signedOut?: boolean;
    }
  | {
      status: "success";
      /** The stored request, for the link to its page. */
      id: string;
      confirmation: QuoteConfirmation;
      /** Everyone the confirmation email is on its way to. */
      emails: string[];
      /** The same request had just been sent: this is the first one again, nothing new was stored. */
      repeat: boolean;
    };

/** The longest company name a request holds. A client's own may be longer. */
const MAX_COMPANY_NAME = 100;

/**
 * Stores a request sent from the portal's "New request" form. The same rules as the website's
 * form (never a dedicated booking, which only our desk makes), filed under the signed-in
 * client and marked as sent from the portal. Dispatch gets the usual alert and every address
 * on the account the confirmation, once the client has theirs on screen.
 */
export async function submitPortalRequest(formData: FormData): Promise<PortalRequestState> {
  // Asked first, and answered in the form rather than with a redirect: a client whose session
  // ran out while they typed keeps their request on screen and can sign in again beside it.
  const client = await getClient();
  if (!client) {
    return { status: "error", signedOut: true, message: "You have been signed out, so this was not sent." };
  }

  const { fleet, business } = await getSiteContent();
  const callUs = `Please call us on ${formatIndianMobile(business.phone)}.`;

  const values = readQuoteForm(formData);
  // The portal's form has neither field. Whatever arrives in them is not the client's to send:
  // a promo code credits a team member, and load details belong to a dedicated booking.
  values.promoCode = "";
  values.loadDescription = "";
  if (!values.companyName.trim()) values.companyName = client.companyName.slice(0, MAX_COMPANY_NAME);

  const parsed = createQuoteRequestSchema(fleet).safeParse(values);
  if (!parsed.success) {
    return { status: "error", message: "Please check the highlighted fields.", fieldErrors: toFieldErrors(parsed.error) };
  }

  const input = parsed.data;
  const plan = planTrucks(input.quantityKg, fleet);
  if (!plan) {
    return { status: "error", fieldErrors: { quantityKg: "Enter the weight in kilograms" } };
  }

  try {
    const requestHeaders = await headers();
    const ip = clientIp(requestHeaders);
    const result = await createPortalRequest(input, plan, {
      ipHash: ip ? hashIp(ip) : null,
      userAgent: requestHeaders.get("user-agent")?.slice(0, 400) ?? null,
    });

    if (result.outcome === "too-many") {
      return {
        status: "error",
        message: `You have sent ${PORTAL_REQUEST_LIMIT} requests in the last hour, which is as many as the portal takes. ${callUs}`,
      };
    }

    if (result.outcome === "created") {
      // Emails go out once the client already has their confirmation on screen.
      after(() => notifyNewQuoteRequest(result.id));
      // The overview and the list this browser kept would not have the new request.
      refreshClientData();
    }

    return {
      status: "success",
      id: result.id,
      confirmation: quoteConfirmation(result.reference, input, plan),
      emails: result.emails,
      repeat: result.outcome === "already-sent",
    };
  } catch (error) {
    // A sign-out in the split second since the check above is a redirect, not a failure.
    unstable_rethrow(error);
    console.error("[portal] Could not store a request", error);
    return { status: "error", message: `We could not send your request just now. ${callUs}` };
  }
}
