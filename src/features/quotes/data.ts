import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { generateReference } from "@/lib/reference";
import { DEDICATED_PLAN, type TruckPlan } from "@/lib/truck-plan";
import type { AnyQuoteRequestInput } from "./schema";

/** Postgres unique-constraint violation, as reported by Prisma. */
const UNIQUE_VIOLATION = "P2002";
const REFERENCE_ATTEMPTS = 5;

export type SubmissionMeta = {
  ipHash: string | null;
  userAgent: string | null;
  /** The team member entering it for a customer. Left out for requests from the website. */
  createdById?: string;
  /** Whose promo code came with it, already checked with `findReferrer`. */
  referrer?: { id: string; promoCode: string } | null;
  /**
   * The registered client it belongs to, already checked by the caller: the one a team member
   * picked, the one signed in to the portal, or the one whose address the website form was
   * sent from. The client sees it in their portal and all their addresses get its emails.
   */
  clientId?: string | null;
  /**
   * Nobody chose the client: the request was filed under them because its email address is
   * one of theirs. The timeline says so, so the team can see why it is in that client's portal.
   */
  clientMatchedByEmail?: boolean;
  /**
   * A dedicated booking: whole trucks for a registered client, with no weight and no price.
   * It is booked (Quoted) from the start. Only the team makes these, so it needs `clientId`
   * and `createdById`.
   */
  dedicated?: boolean;
  /** Sent by the client from their portal. Needs `clientId`. */
  viaPortal?: boolean;
};

/**
 * The team member a promo code belongs to, or null when no account that can still sign in has
 * it: a switched-off account's code stops working.
 */
export function findReferrer(promoCode: string): Promise<{ id: string; name: string; promoCode: string } | null> {
  return db().adminUser.findFirst({
    where: { promoCode, disabledAt: null },
    select: { id: true, name: true, promoCode: true },
  });
}

/** Number of quote requests received from one hashed IP since the given time. */
export function countQuoteRequestsFrom(ipHash: string, since: Date): Promise<number> {
  return db().quoteRequest.count({
    where: { ipHash, createdAt: { gte: since } },
  });
}

/** Number of requests one client has sent from their portal since the given time. */
export function countPortalRequestsFrom(clientId: string, since: Date): Promise<number> {
  return db().quoteRequest.count({
    where: { clientId, viaPortal: true, createdAt: { gte: since } },
  });
}

/** The timeline entry of a request that was filed under a client by its email address alone. */
const CLIENT_MATCHED_BY_EMAIL = "Filed under a registered client: its email address is one of theirs";

/** A calendar day as the database stores it: midnight UTC. */
function storedDate(isoDate: string | undefined): Date | null {
  return isoDate ? new Date(`${isoDate}T00:00:00Z`) : null;
}

/**
 * The part of a new request that depends on its kind. A dedicated booking has no weight and
 * no suggested trucks and is booked (Quoted) at once, so it is in the fleet queue straight
 * away; anything else starts as New with its weight and the plan made from it.
 *
 * The throws guard against a mistake in the calling code, never against what a customer
 * typed: every caller validates first.
 */
function loadFor(input: AnyQuoteRequestInput, plan: TruckPlan | null, meta: SubmissionMeta) {
  if (meta.viaPortal && !meta.clientId) throw new Error("A request from the portal needs its client.");

  if (meta.dedicated) {
    if (!meta.clientId || !meta.createdById || meta.viaPortal) {
      throw new Error("A dedicated booking is entered by the team, for a registered client.");
    }
    return {
      status: "QUOTED",
      dedicated: true,
      quantityKg: null,
      loadDescription: input.loadDescription ?? null,
      loadType: DEDICATED_PLAN.loadType,
      truckPlan: DEDICATED_PLAN.trucks,
    } satisfies Partial<Prisma.QuoteRequestUncheckedCreateInput>;
  }

  if (input.quantityKg === undefined || !plan) {
    throw new Error("A request needs its weight and truck plan unless it is dedicated.");
  }
  return {
    status: "NEW",
    dedicated: false,
    quantityKg: input.quantityKg,
    loadDescription: null,
    loadType: plan.loadType,
    truckPlan: plan.trucks,
  } satisfies Partial<Prisma.QuoteRequestUncheckedCreateInput>;
}

/**
 * Stores a validated quote request and returns its customer-facing reference. `plan` is the
 * truck plan made from the weight, or null for a dedicated booking (`meta.dedicated`), which
 * has neither.
 */
export async function createQuoteRequest(
  input: AnyQuoteRequestInput,
  plan: TruckPlan | null,
  meta: SubmissionMeta,
): Promise<{ id: string; reference: string }> {
  const load = loadFor(input, plan, meta);

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db().quoteRequest.create({
        data: {
          reference: generateReference(),
          originState: input.originState,
          originCity: input.originCity,
          destinationState: input.destinationState,
          destinationCity: input.destinationCity,
          material: input.material,
          ...load,
          pickupDate: storedDate(input.pickupDate),
          deliveryDate: storedDate(input.deliveryDate),
          notes: input.notes ?? null,
          contactName: input.contactName,
          companyName: input.companyName ?? null,
          phone: input.phone,
          email: input.email ?? null,
          clientId: meta.clientId ?? null,
          viaPortal: meta.viaPortal === true,
          ...(meta.clientId && meta.clientMatchedByEmail
            ? { activities: { create: { type: "CLIENT_CHANGE" as const, body: CLIENT_MATCHED_BY_EMAIL } } }
            : {}),
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          createdById: meta.createdById ?? null,
          referrerId: meta.referrer?.id ?? null,
          promoCode: meta.referrer?.promoCode ?? null,
        },
        select: { id: true, reference: true },
      });
    } catch (error) {
      // A reference collision is astronomically rare; draw a new code and retry.
      const collided =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION;
      if (!collided || attempt >= REFERENCE_ATTEMPTS) throw error;
    }
  }
}

/** Adds a system entry (no author) to a request's timeline, such as "email sent". */
export async function recordNotification(quoteRequestId: string, body: string): Promise<void> {
  await db().quoteActivity.create({ data: { quoteRequestId, type: "NOTIFICATION", body } });
}
