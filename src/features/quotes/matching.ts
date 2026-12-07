import type { Prisma } from "@/generated/prisma/client";
import { startOfDayInIndia, startOfNextDayInIndia } from "@/lib/dates";
import type { InboxFilters } from "./filters";

// How the inbox filters turn into a database query, and how the "pickup or delivery date"
// order puts requests in line. Kept apart from ./admin.ts, which adds the session and the
// database, so these rules are plain functions that tests can call.

/** A calendar day as the database stores it: midnight UTC. */
function storedDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

/** Every filter except status, which is applied separately so the tab counts ignore it. */
export function matching(
  filters: Omit<InboxFilters, "status" | "sort" | "page" | "size" | "view">,
): Prisma.QuoteRequestWhereInput {
  const where: Prisma.QuoteRequestWhereInput = {};
  if (filters.material !== "ALL") where.material = filters.material;
  if (filters.loadType !== "ALL") where.loadType = filters.loadType;
  if (filters.quoted === "YES") where.quotedAmount = { not: null };
  // "Not quoted yet" is what still waits for a price. A dedicated booking never gets one.
  if (filters.quoted === "NO") {
    where.quotedAmount = null;
    where.dedicated = false;
  }
  if (filters.originState) where.originState = filters.originState;
  if (filters.destinationState) where.destinationState = filters.destinationState;
  if (filters.referrer === "NONE") where.referrerId = null;
  else if (filters.referrer) where.referrer = { promoCode: filters.referrer };

  // Received on calendar days in India time.
  if (filters.from || filters.to) {
    where.createdAt = {
      ...(filters.from ? { gte: startOfDayInIndia(filters.from) } : {}),
      ...(filters.to ? { lt: startOfNextDayInIndia(filters.to) } : {}),
    };
  }

  // The two "either of these" conditions below must both hold, so each is its own group.
  const groups: Prisma.QuoteRequestWhereInput[] = [];

  // A request is in the date range when its pickup or its delivery falls inside it: the desk
  // enters delivery dates, the website either. Both are stored as plain dates.
  if (filters.pickupFrom || filters.pickupTo) {
    const range = {
      ...(filters.pickupFrom ? { gte: storedDate(filters.pickupFrom) } : {}),
      ...(filters.pickupTo ? { lte: storedDate(filters.pickupTo) } : {}),
    };
    groups.push({ OR: [{ pickupDate: range }, { deliveryDate: range }] });
  }

  if (filters.q) {
    const contains = { contains: filters.q, mode: "insensitive" } as const;
    const digits = filters.q.replace(/\D/g, "");
    groups.push({
      OR: [
        { reference: contains },
        { contactName: contains },
        { companyName: contains },
        { email: contains },
        { originCity: contains },
        { originState: contains },
        { destinationCity: contains },
        { destinationState: contains },
        // What a dedicated booking carries, in the team's words.
        { loadDescription: contains },
        // The registered client it is filed under, by company or by any of their addresses.
        { client: { is: { OR: [{ companyName: contains }, { emails: { some: { email: contains } } }] } } },
        // Phone numbers are stored without spaces, so match on the digits alone.
        ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
      ],
    });
  }

  if (groups.length > 0) where.AND = groups;
  return where;
}

export function inStatus(status: InboxFilters["status"]): Prisma.QuoteRequestWhereInput {
  return status === "ALL" ? { status: { not: "SPAM" } } : { status };
}

type Dated = { pickupDate: Date | null; deliveryDate: Date | null };

/** The earlier of a request's pickup and delivery dates, or the one it has; null with neither. */
export function earliestDate(row: Dated): Date | null {
  if (row.pickupDate && row.deliveryDate) return row.pickupDate <= row.deliveryDate ? row.pickupDate : row.deliveryDate;
  return row.pickupDate ?? row.deliveryDate;
}

/**
 * The "pickup or delivery date" order: the request whose earliest date comes soonest first,
 * requests without any date last, and the newest first among those on the same day.
 */
export function byEarliestDate(a: Dated & { createdAt: Date }, b: Dated & { createdAt: Date }): number {
  const first = earliestDate(a);
  const second = earliestDate(b);
  if (first && second && first.getTime() !== second.getTime()) return first.getTime() - second.getTime();
  if (first && !second) return -1;
  if (!first && second) return 1;
  return b.createdAt.getTime() - a.createdAt.getTime();
}
