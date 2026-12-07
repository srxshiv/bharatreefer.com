import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { Prisma, QuoteActivityType } from "@/generated/prisma/client";
import type { Role } from "@/features/auth/roles";
import { ADMIN_DATA_TAG, ADMIN_PAGE_CACHE, requireAdmin, requireUser } from "@/features/auth/session";
import { getClientOption } from "@/features/clients/data";
import { findActiveClientIdByEmail } from "@/features/clients/recipients";
import type { ClientOption } from "@/features/clients/types";
import { formatIsoDate, toIsoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { formatInr } from "@/lib/format";
import type { TruckPlan } from "@/lib/truck-plan";
import { createQuoteRequest } from "./data";
import type { InboxFilters } from "./filters";
import { byEarliestDate, inStatus, matching } from "./matching";
import { dateOrderError, type AnyQuoteRequestInput } from "./schema";
import { QUOTE_STATUSES, STATUS_LABELS, missingForQuoted, type QuotedRequirement, type QuoteStatusId } from "./status";
import { visibleTo } from "./visibility";

// Every function here checks the session first. Pages, actions and the export route
// all go through this file, so there is no way to reach quote data without signing in.
// Staff only ever reach their own requests (see ./visibility): the rule is part of each query.

/** Most rows a single CSV export will return. */
const EXPORT_LIMIT = 5000;

const inboxSelect = {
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
  contactName: true,
  companyName: true,
  phone: true,
  quotedAmount: true,
  pickupDate: true,
  deliveryDate: true,
  viaPortal: true,
  createdAt: true,
  createdById: true,
  referrerId: true,
  promoCode: true,
  clientId: true,
  client: { select: { companyName: true, disabledAt: true } },
} satisfies Prisma.QuoteRequestSelect;

const exportSelect = {
  ...inboxSelect,
  email: true,
  notes: true,
} satisfies Prisma.QuoteRequestSelect;

const detailSelect = {
  ...exportSelect,
  updatedAt: true,
} satisfies Prisma.QuoteRequestSelect;

/** The team member who entered a request for a customer. Null on requests from the website or the portal. */
export type Creator = { name: string; role: Role } | null;
/** The team member whose promo code the request is credited to: they brought the customer. */
export type Referrer = { name: string; promoCode: string } | null;
/**
 * The registered client a request is filed under (its id is the row's `clientId`). `disabled`:
 * the client has been switched off, so it is no longer in the client picker. Null when the
 * request belongs to no client.
 */
export type QuoteClient = { companyName: string; disabled: boolean } | null;

type StoredClient = { companyName: string; disabledAt: Date | null } | null;

type WithPeople<T> = Omit<T, "createdById" | "referrerId" | "client"> & {
  createdBy: Creator;
  referrer: Referrer;
  client: QuoteClient;
};

export type InboxRow = WithPeople<Prisma.QuoteRequestGetPayload<{ select: typeof inboxSelect }>>;
export type ExportRow = WithPeople<Prisma.QuoteRequestGetPayload<{ select: typeof exportSelect }>>;
export type QuoteActivityEntry = {
  id: string;
  type: QuoteActivityType;
  body: string;
  createdAt: Date;
  author: { name: string } | null;
};

export type QuoteDetail = WithPeople<Prisma.QuoteRequestGetPayload<{ select: typeof detailSelect }>> & {
  activities: QuoteActivityEntry[];
};

export type StatusCounts = Record<QuoteStatusId | "ALL", number>;
/** Sum of the quoted amounts in each stage, in rupees. */
export type StatusValues = Record<QuoteStatusId, number>;

type TeamDirectory = Map<string, { name: string; role: Role; promoCode: string }>;

/**
 * Every account's name, role and code, read alongside a page's other queries to show who wrote
 * a note, entered a request or brought the customer. One row per team member, so it stays
 * small; switched-off accounts are included because their names stay on what they did.
 */
async function loadTeam(): Promise<TeamDirectory> {
  const members = await db().adminUser.findMany({ select: { id: true, name: true, role: true, promoCode: true } });
  return new Map(members.map(({ id, ...member }) => [id, member]));
}

function withPeople<T extends { createdById: string | null; referrerId: string | null; client: StoredClient }>(
  { createdById, referrerId, client, ...row }: T,
  team: TeamDirectory,
): WithPeople<T> {
  const creator = createdById ? team.get(createdById) : undefined;
  const referrer = referrerId ? team.get(referrerId) : undefined;
  return {
    ...row,
    createdBy: creator ? { name: creator.name, role: creator.role } : null,
    referrer: referrer ? { name: referrer.name, promoCode: referrer.promoCode } : null,
    client: client ? { companyName: client.companyName, disabled: client.disabledAt !== null } : null,
  };
}

/** A team member a request can be credited to, for the "Brought by" filter and picker. Admins only. */
export type ReferrerOption = { id: string; name: string; promoCode: string; disabled: boolean };

export async function listReferrers(): Promise<ReferrerOption[]> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  const [, members] = await Promise.all([
    requireAdmin(),
    db().adminUser.findMany({
      orderBy: [{ disabledAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
      select: { id: true, name: true, promoCode: true, disabledAt: true },
    }),
  ]);
  return members.map(({ disabledAt, ...member }) => ({ ...member, disabled: disabledAt !== null }));
}

function ordering(sort: Exclude<InboxFilters["sort"], "pickup">): Prisma.QuoteRequestOrderByWithRelationInput[] {
  return sort === "oldest" ? [{ createdAt: "asc" }] : [{ createdAt: "desc" }];
}

/** Most requests the "pickup or delivery date" order sorts; beyond that, the oldest are left out. */
const DATE_ORDER_LIMIT = 20_000;

type OrderedQuery = {
  where: Prisma.QuoteRequestWhereInput;
  orderBy?: Prisma.QuoteRequestOrderByWithRelationInput[];
  skip?: number;
  take?: number;
};

/**
 * One page of requests in the chosen order; `load` reads the rows with the caller's own
 * columns. Newest and oldest first are left to the database. The "pickup or delivery date"
 * order goes by the earlier of two columns, which Prisma cannot sort by, so for it the
 * matching requests' dates are read on their own (four small columns), put in order here, and
 * only the wanted page is then read in full, still under the same `where`.
 */
async function findInOrder<Row extends { id: string }>(
  where: Prisma.QuoteRequestWhereInput,
  sort: InboxFilters["sort"],
  { skip = 0, take }: { skip?: number; take: number },
  load: (query: OrderedQuery) => Promise<Row[]>,
): Promise<Row[]> {
  if (sort !== "pickup") return load({ where, orderBy: ordering(sort), skip, take });

  const dated = await db().quoteRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: DATE_ORDER_LIMIT,
    select: { id: true, pickupDate: true, deliveryDate: true, createdAt: true },
  });
  const ids = dated
    .sort(byEarliestDate)
    .slice(skip, skip + take)
    .map((row) => row.id);
  if (ids.length === 0) return [];

  const position = new Map(ids.map((id, index) => [id, index]));
  const rows = await load({ where: { AND: [where, { id: { in: ids } }] } });
  return rows.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
}

export async function listQuoteRequests(filters: InboxFilters): Promise<{
  rows: InboxRow[];
  total: number;
  pageCount: number;
  counts: StatusCounts;
  values: StatusValues;
}> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  // Who is asking decides which requests are in play, so the session check comes first.
  const user = await requireUser();
  const base = { AND: [visibleTo(user), matching(filters)] };
  const where = { AND: [base, inStatus(filters.status)] };

  const [rows, grouped, team] = await Promise.all([
    findInOrder(where, filters.sort, { skip: (filters.page - 1) * filters.size, take: filters.size }, (query) =>
      db().quoteRequest.findMany({ ...query, select: inboxSelect }),
    ),
    db().quoteRequest.groupBy({
      by: ["status"],
      where: base,
      _count: { _all: true },
      _sum: { quotedAmount: true },
    }),
    loadTeam(),
  ]);

  const { counts, values } = tally(grouped);
  // The per-status counts already hold the total for the current tab.
  const total = counts[filters.status];
  return {
    rows: rows.map((row) => withPeople(row, team)),
    total,
    pageCount: Math.max(1, Math.ceil(total / filters.size)),
    counts,
    values,
  };
}

function tally(
  grouped: Array<{ status: QuoteStatusId; _count: { _all: number }; _sum: { quotedAmount: number | null } }>,
): { counts: StatusCounts; values: StatusValues } {
  const counts = Object.fromEntries([["ALL", 0], ...QUOTE_STATUSES.map((status) => [status, 0])]) as StatusCounts;
  const values = Object.fromEntries(QUOTE_STATUSES.map((status) => [status, 0])) as StatusValues;
  for (const group of grouped) {
    counts[group.status] = group._count._all;
    values[group.status] = group._sum.quotedAmount ?? 0;
    if (group.status !== "SPAM") counts.ALL += group._count._all;
  }
  return { counts, values };
}

/** Requests on the pipeline board: the newest in each open stage. */
// Quoted is booked: the board ends there, and Completed, Lost and Spam are in the list.
export const BOARD_STAGES = ["NEW", "CONTACTED", "QUOTED"] as const satisfies readonly QuoteStatusId[];
export type BoardStage = (typeof BOARD_STAGES)[number];
/** Most cards loaded per column. The column links to the full list beyond that. */
export const BOARD_COLUMN_LIMIT = 30;

export async function listBoard(filters: InboxFilters): Promise<{
  columns: Record<BoardStage, InboxRow[]>;
  counts: StatusCounts;
  values: StatusValues;
  /** Kilograms already on trucks, for each quoted request that has any. */
  placedKg: Record<string, number>;
  /**
   * How many trucks each quoted request has been put on (on board or delivered). A dedicated
   * booking has no weight to compare `placedKg` with: it is on trucks once this is above zero.
   */
  placedTrucks: Record<string, number>;
  /** When the board was read, for showing how long ago each request arrived. */
  readAt: number;
}> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  const user = await requireUser();
  const base = { AND: [visibleTo(user), matching(filters)] };
  const [team, placed, grouped, ...columns] = await Promise.all([
    loadTeam(),
    db().truckAssignment.groupBy({
      by: ["quoteRequestId"],
      where: { quoteRequest: { status: "QUOTED", ...visibleTo(user) } },
      _sum: { loadKg: true },
      _count: { _all: true },
    }),
    db().quoteRequest.groupBy({
      by: ["status"],
      where: base,
      _count: { _all: true },
      _sum: { quotedAmount: true },
    }),
    ...BOARD_STAGES.map((status) =>
      findInOrder({ AND: [base, { status }] }, filters.sort, { take: BOARD_COLUMN_LIMIT }, (query) =>
        db().quoteRequest.findMany({ ...query, select: inboxSelect }),
      ),
    ),
  ]);

  const { counts, values } = tally(grouped);
  return {
    readAt: Date.now(),
    placedKg: Object.fromEntries(placed.map((row) => [row.quoteRequestId, row._sum.loadKg ?? 0])),
    placedTrucks: Object.fromEntries(placed.map((row) => [row.quoteRequestId, row._count._all])),
    columns: Object.fromEntries(
      BOARD_STAGES.map((stage, index) => [stage, columns[index].map((row) => withPeople(row, team))]),
    ) as Record<BoardStage, InboxRow[]>,
    counts,
    values,
  };
}

export async function getQuoteRequest(id: string): Promise<QuoteDetail | null> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  // The request, its timeline and the team's names run together. Nested includes would be
  // fetched one after another instead. A request the team member may not see is not found.
  const user = await requireUser();
  const [quote, activities, team] = await Promise.all([
    db().quoteRequest.findFirst({ where: { id, ...visibleTo(user) }, select: detailSelect }),
    db().quoteActivity.findMany({
      where: { quoteRequestId: id },
      orderBy: { createdAt: "desc" },
      select: { id: true, type: true, body: true, createdAt: true, authorId: true },
    }),
    loadTeam(),
  ]);
  if (!quote) return null;

  return {
    ...withPeople(quote, team),
    activities: activities.map(({ authorId, ...activity }) => {
      const author = authorId ? team.get(authorId) : undefined;
      return { ...activity, author: author ? { name: author.name } : null };
    }),
  };
}

/**
 * Rows for the CSV export, using the same filters and order as the inbox. With `ids`, just
 * those requests (the rows ticked in the list), whatever the filters.
 */
export async function exportQuoteRequests(filters: InboxFilters, ids?: string[]): Promise<ExportRow[]> {
  const user = await requireUser();
  const where = {
    AND: [visibleTo(user), ids ? { id: { in: ids } } : { AND: [matching(filters), inStatus(filters.status)] }],
  };
  const [rows, team] = await Promise.all([
    findInOrder(where, filters.sort, { take: EXPORT_LIMIT }, (query) =>
      db().quoteRequest.findMany({ ...query, select: exportSelect }),
    ),
    loadTeam(),
  ]);
  return rows.map((row) => withPeople(row, team));
}

export type NewCustomerRequest = {
  /** Whose promo code came with it, already checked with `findReferrer`. */
  referrer: { id: string; promoCode: string } | null;
  /** The registered client it is for, as the browser named it. Checked here. */
  clientId: string | null;
  /** A dedicated booking: whole trucks for that client, booked at once. Needs `clientId`. */
  dedicated: boolean;
};

export type NewCustomerRequestOutcome =
  /** The client is gone or switched off, or a dedicated booking named none. Nothing was stored. */
  | { result: "no-client" }
  | {
      result: "created";
      id: string;
      reference: string;
      createdBy: { name: string; role: Role };
      /** The client it was filed under (the one chosen, or the one its email belongs to), as the picker lists it. */
      client: ClientOption | null;
    };

/**
 * Enters a request for a customer who called, messaged or walked in. It is stored like one
 * from the website, recorded as created by the signed-in team member and credited to the
 * holder of `referrer`'s promo code (already checked by the caller), if any. With a client it
 * is filed under them; with none chosen, it is still filed under the client whose address its
 * email is, the same rule the website form follows. A dedicated booking (`input` validated as
 * one, `plan` null) is only made for a chosen client and starts out booked.
 */
export async function createQuoteRequestForCustomer(
  input: AnyQuoteRequestInput,
  plan: TruckPlan | null,
  { referrer, clientId, dedicated }: NewCustomerRequest,
): Promise<NewCustomerRequestOutcome> {
  const user = await requireUser();
  // The id came from the browser: the client has to exist and still be switched on.
  const chosen = clientId ? await getClientOption(clientId) : null;
  if ((clientId || dedicated) && !chosen) return { result: "no-client" };

  // Nobody was chosen, but the address may be a client's all the same: the request is theirs.
  const owner = chosen ? null : await findActiveClientIdByEmail(input.email);
  const matched = owner ? await getClientOption(owner) : null;
  const client = chosen ?? matched;

  const created = await createQuoteRequest(input, plan, {
    ipHash: null,
    userAgent: null,
    createdById: user.id,
    referrer,
    clientId: client?.id ?? null,
    clientMatchedByEmail: matched !== null,
    dedicated,
  });
  return { result: "created", ...created, createdBy: { name: user.name, role: user.role }, client };
}

/**
 * Credits a request to another team member, or to nobody: for a customer who forgot the code,
 * or one entered by mistake. Admins only, so staff cannot claim each other's customers.
 */
export async function setQuoteReferrer(
  id: string,
  referrerId: string | null,
): Promise<"updated" | "unchanged" | "not-found" | "no-member"> {
  const admin = await requireAdmin();

  return db().$transaction(async (tx) => {
    const current = await tx.quoteRequest.findUnique({ where: { id }, select: { referrerId: true } });
    if (!current) return "not-found";
    if (current.referrerId === referrerId) return "unchanged";

    const referrer = referrerId
      ? await tx.adminUser.findUnique({ where: { id: referrerId }, select: { name: true, promoCode: true } })
      : null;
    if (referrerId && !referrer) return "no-member";

    await tx.quoteRequest.update({
      where: { id },
      data: {
        referrerId,
        promoCode: referrer?.promoCode ?? null,
        activities: {
          create: {
            authorId: admin.id,
            type: "REFERRER_CHANGE",
            body: referrer ? `Credited to ${referrer.name} (${referrer.promoCode})` : "No longer credited to anyone",
          },
        },
      },
    });
    return "updated";
  });
}

export type SetQuoteClientOutcome =
  | "updated"
  | "unchanged"
  | "not-found"
  /** The client chosen does not exist, or has been switched off. */
  | "no-client"
  /** A dedicated booking always belongs to a client: it can be moved to another, never unlinked. */
  | "dedicated-needs-client";

/**
 * Files a request under a registered client, moves it to another, or (with null) unlinks it.
 * The client then sees it in their portal and all their addresses get its emails. Admins
 * only: it decides who can see the request from outside.
 */
export async function setQuoteClient(id: string, clientId: string | null): Promise<SetQuoteClientOutcome> {
  const admin = await requireAdmin();

  return db().$transaction(async (tx): Promise<SetQuoteClientOutcome> => {
    const current = await tx.quoteRequest.findUnique({
      where: { id },
      select: { clientId: true, dedicated: true, client: { select: { companyName: true } } },
    });
    if (!current) return "not-found";
    if (current.clientId === clientId) return "unchanged";
    if (clientId === null && current.dedicated) return "dedicated-needs-client";

    const client = clientId
      ? await tx.client.findFirst({ where: { id: clientId, disabledAt: null }, select: { companyName: true } })
      : null;
    if (clientId && !client) return "no-client";

    const from = current.client?.companyName;
    await tx.quoteRequest.update({
      where: { id },
      data: {
        clientId,
        activities: {
          create: {
            authorId: admin.id,
            type: "CLIENT_CHANGE",
            body: client
              ? from
                ? `Moved from client ${from} to client ${client.companyName}`
                : `Filed under client ${client.companyName}`
              : `No longer filed under ${from ? `client ${from}` : "a client"}`,
          },
        },
      },
    });
    return "updated";
  });
}

function describePriceChange(from: number | null, to: number | null): string {
  if (to === null) return "Quote removed";
  if (from === null) return `Quote set to ${formatInr(to)}`;
  return `Quote changed from ${formatInr(from)} to ${formatInr(to)}`;
}

/** "Pickup set for 9 Oct 2026", "Delivery moved from … to …", "Pickup date removed". */
function describeDateChange(name: "Pickup" | "Delivery", from: string | null, to: string | null): string {
  if (to === null) return `${name} date removed`;
  if (from === null) return `${name} set for ${formatIsoDate(to)}`;
  return `${name} moved from ${formatIsoDate(from)} to ${formatIsoDate(to)}`;
}

/** A calendar day as the database stores it: midnight UTC. */
function storedDate(isoDate: string | null): Date | null {
  return isoDate ? new Date(`${isoDate}T00:00:00Z`) : null;
}

export type QuoteUpdate = {
  status: QuoteStatusId;
  /** Whole rupees, or null to clear. Left out, the saved price stays. Ignored for a dedicated booking, which has no price. */
  quotedAmount?: number | null;
  /** "YYYY-MM-DD", or null to clear. Left out, the saved date stays. */
  pickupDate?: string | null;
  /** "YYYY-MM-DD", or null to clear. Left out, the saved date stays. */
  deliveryDate?: string | null;
};

export type QuoteUpdateOutcome =
  | { result: "not-found" }
  | { result: "unchanged" }
  /** Quoted means booked, so it needs the price and a pickup or delivery date first. */
  | { result: "needs-quote"; missing: QuotedRequirement[] }
  /** The dates were changed so that delivery falls before pickup. Nothing was saved. */
  | { result: "dates-out-of-order" }
  /**
   * `quoted`: it has just become Quoted, so the customer is emailed: the quote, or for a
   * `dedicated` booking, which has no price, the booking confirmation.
   */
  | { result: "updated"; quoted: boolean; dedicated: boolean };

/**
 * Saves the status, the quoted amount and the pickup and delivery dates, logging each change
 * in the request's timeline. A request can only be Quoted (booked) with a price and at least
 * one of the dates; a dedicated booking needs neither and never takes a price. A quoted
 * request that goes back to an earlier stage, or is lost, comes off its trucks; one marked
 * Completed has its loads delivered. A changed pickup or delivery date sends the truck notice
 * again.
 */
export async function updateQuoteRequest(id: string, update: QuoteUpdate): Promise<QuoteUpdateOutcome> {
  const admin = await requireUser();

  return db().$transaction(async (tx): Promise<QuoteUpdateOutcome> => {
    const current = await tx.quoteRequest.findFirst({
      where: { id, ...visibleTo(admin) },
      select: { status: true, quotedAmount: true, pickupDate: true, deliveryDate: true, dedicated: true },
    });
    if (!current) return { result: "not-found" };
    const { dedicated } = current;
    const quotedAmount = dedicated || update.quotedAmount === undefined ? current.quotedAmount : update.quotedAmount;
    const savedPickup = current.pickupDate ? toIsoDate(current.pickupDate) : null;
    const pickupDate = update.pickupDate === undefined ? savedPickup : update.pickupDate;
    const savedDelivery = current.deliveryDate ? toIsoDate(current.deliveryDate) : null;
    const deliveryDate = update.deliveryDate === undefined ? savedDelivery : update.deliveryDate;
    const datesChanged = savedPickup !== pickupDate || savedDelivery !== deliveryDate;

    // Only a change of dates is held to the rule, so an old request can still change stage.
    if (datesChanged && dateOrderError(pickupDate, deliveryDate)) return { result: "dates-out-of-order" };

    if (update.status === "QUOTED") {
      const missing = missingForQuoted({ dedicated, quotedAmount, pickupDate, deliveryDate });
      if (missing.length > 0) return { result: "needs-quote", missing };
    }

    const changes: Array<{ type: QuoteActivityType; body: string }> = [];
    if (current.status !== update.status) {
      changes.push({
        type: "STATUS_CHANGE",
        body: `Status changed from ${STATUS_LABELS[current.status]} to ${STATUS_LABELS[update.status]}`,
      });
    }
    if (current.quotedAmount !== quotedAmount) {
      changes.push({
        type: "PRICE_CHANGE",
        body: describePriceChange(current.quotedAmount, quotedAmount),
      });
    }
    if (savedPickup !== pickupDate) {
      changes.push({ type: "PICKUP_CHANGE", body: describeDateChange("Pickup", savedPickup, pickupDate) });
    }
    if (savedDelivery !== deliveryDate) {
      changes.push({ type: "DELIVERY_CHANGE", body: describeDateChange("Delivery", savedDelivery, deliveryDate) });
    }
    if (changes.length === 0) return { result: "unchanged" };

    // Loads still on board follow the request: delivered when it is marked Completed, taken
    // off their trucks when it goes back to an earlier stage or is lost.
    if (current.status === "QUOTED" && update.status === "COMPLETED") {
      const { count } = await tx.truckAssignment.updateMany({
        where: { quoteRequestId: id, deliveredAt: null },
        data: { deliveredAt: new Date() },
      });
      if (count > 0) {
        changes.push({ type: "ASSIGNMENT", body: count === 1 ? "Delivered; its truck is free" : `Delivered; its ${count} trucks are free` });
      }
    } else if (current.status === "QUOTED" && update.status !== "QUOTED") {
      const { count } = await tx.truckAssignment.deleteMany({ where: { quoteRequestId: id, deliveredAt: null } });
      if (count > 0) {
        changes.push({ type: "ASSIGNMENT", body: count === 1 ? "Taken off its truck" : `Taken off its ${count} trucks` });
      }
    }
    // Only quoted requests go on trucks, so asks still waiting for an admin lapse.
    if (current.status === "QUOTED" && update.status !== "QUOTED") {
      const { count } = await tx.loadRequest.updateMany({
        where: { quoteRequestId: id, status: "PENDING" },
        data: { status: "CANCELLED", decidedAt: new Date() },
      });
      if (count > 0) {
        changes.push({ type: "ASSIGNMENT", body: count === 1 ? "Truck request withdrawn" : `${count} truck requests withdrawn` });
      }
    }
    // The customer is told which truck is coming by the dates: a new date, a new notice.
    if (datesChanged) {
      await tx.truckAssignment.updateMany({ where: { quoteRequestId: id, deliveredAt: null }, data: { noticeSentAt: null } });
    }

    await tx.quoteRequest.update({
      where: { id },
      data: {
        status: update.status,
        quotedAmount,
        pickupDate: storedDate(pickupDate),
        deliveryDate: storedDate(deliveryDate),
        activities: { create: changes.map((change) => ({ ...change, authorId: admin.id })) },
      },
    });
    return { result: "updated", quoted: current.status !== "QUOTED" && update.status === "QUOTED", dedicated };
  });
}

/** Adds an internal note. Returns false when the request does not exist. */
export async function addQuoteNote(id: string, body: string): Promise<boolean> {
  const admin = await requireUser();

  const exists = await db().quoteRequest.findFirst({ where: { id, ...visibleTo(admin) }, select: { id: true } });
  if (!exists) return false;

  await db().quoteActivity.create({
    data: { quoteRequestId: id, authorId: admin.id, type: "NOTE", body },
  });
  return true;
}
