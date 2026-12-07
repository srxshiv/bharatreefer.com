import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { ADMIN_DATA_TAG, ADMIN_PAGE_CACHE, requireAdmin, requireUser } from "@/features/auth/session";
import type { MaterialId } from "@/config/materials";
import type { QuoteStatusId } from "@/features/quotes/status";
import { toIsoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { MAX_CLIENT_EMAILS, type ClientDetailsInput } from "./schema";
import { clientStatus, type ClientSourceId, type ClientStatus } from "./status";
import type { ClientOption } from "./types";

// The desk's side of client accounts. Every function here checks the session first: the picker
// is for anyone signed in to the desk, everything else is for admins. The one exception is
// `linkQuotesToClient`, which the portal also calls when a client sets their first password;
// it takes no input from the browser beyond a client id the caller has already established.

/** Postgres unique-constraint violation, as reported by Prisma. */
const UNIQUE_VIOLATION = "P2002";

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION;
}

/** Ids are cuids. Anything else from the browser is not worth a query. */
export function isClientId(id: unknown): id is string {
  return typeof id === "string" && /^[a-z0-9]{1,64}$/i.test(id);
}

/** The primary address first, then the others in the order they were added. */
const emailOrder = [{ isPrimary: "desc" }, { createdAt: "asc" }] satisfies Prisma.ClientEmailOrderByWithRelationInput[];

/**
 * Company names in the order a person expects: "acme" beside "Acme", not after "Zenith". The
 * database sorts by its own collation, which on some hosts puts capitals first.
 */
function byCompany(a: { companyName: string }, b: { companyName: string }): number {
  return a.companyName.localeCompare(b.companyName, "en", { sensitivity: "base", numeric: true });
}

const optionSelect = {
  id: true,
  companyName: true,
  contactName: true,
  phone: true,
  emails: { orderBy: emailOrder, select: { email: true } },
} satisfies Prisma.ClientSelect;

function toOption({ emails, ...client }: Prisma.ClientGetPayload<{ select: typeof optionSelect }>): ClientOption {
  return { ...client, emails: emails.map((row) => row.email) };
}

/**
 * The clients a request can be entered for, by company name: every client that is not switched
 * off, whether or not it has signed in yet. For anyone signed in to the desk.
 */
export async function listClientOptions(): Promise<ClientOption[]> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  const [, clients] = await Promise.all([
    requireUser(),
    db().client.findMany({
      where: { disabledAt: null },
      orderBy: [{ companyName: "asc" }, { createdAt: "asc" }],
      select: optionSelect,
    }),
  ]);
  return clients.map(toOption).sort(byCompany);
}

/**
 * One client for the picker, or null when it does not exist or is switched off. Read fresh
 * every time (never cached): saves use it to check the client a browser named.
 */
export async function getClientOption(id: string): Promise<ClientOption | null> {
  await requireUser();
  if (!isClientId(id)) return null;
  const client = await db().client.findFirst({ where: { id, disabledAt: null }, select: optionSelect });
  return client ? toOption(client) : null;
}

/** A client as the Clients page lists it. */
export type ClientListItem = {
  id: string;
  companyName: string;
  contactName: string;
  /** E.164 */
  phone: string;
  city: string | null;
  state: string | null;
  /** The primary address first. */
  emails: string[];
  source: ClientSourceId;
  status: ClientStatus;
  /** Requests filed under the client, whatever their stage. */
  requests: number;
  lastLoginAt: Date | null;
  createdAt: Date;
};

/** Every client, the ones that can use the portal first, by company name. Admins only. */
export async function listClients(): Promise<ClientListItem[]> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  // Two reads whatever the number of clients: the clients with their addresses, and one count
  // of requests per client.
  const [, clients, counts] = await Promise.all([
    requireAdmin(),
    db().client.findMany({
      orderBy: [{ disabledAt: { sort: "asc", nulls: "first" } }, { companyName: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        companyName: true,
        contactName: true,
        phone: true,
        city: true,
        state: true,
        source: true,
        passwordHash: true,
        disabledAt: true,
        lastLoginAt: true,
        createdAt: true,
        emails: { orderBy: emailOrder, select: { email: true } },
      },
    }),
    db().quoteRequest.groupBy({
      by: ["clientId"],
      where: { clientId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const requests = new Map(counts.map((row) => [row.clientId, row._count._all]));
  // The password hash stops here: the page only learns whether there is one.
  return clients
    .map(({ passwordHash, disabledAt, emails, ...client }) => ({
      ...client,
      emails: emails.map((row) => row.email),
      status: clientStatus({ disabledAt, hasPassword: passwordHash !== null }),
      requests: requests.get(client.id) ?? 0,
    }))
    .sort((a, b) => Number(a.status === "DISABLED") - Number(b.status === "DISABLED") || byCompany(a, b));
}

/** One of a client's addresses, as the desk manages it. */
export type ClientAddress = { id: string; email: string; isPrimary: boolean };

/** One of a client's requests, as their page on the desk lists it. */
export type ClientRequestRow = {
  id: string;
  reference: string;
  status: QuoteStatusId;
  originCity: string;
  destinationCity: string;
  material: MaterialId;
  quantityKg: number | null;
  loadDescription: string | null;
  dedicated: boolean;
  viaPortal: boolean;
  /** "YYYY-MM-DD" */
  pickupDate: string | null;
  /** "YYYY-MM-DD" */
  deliveryDate: string | null;
  quotedAmount: number | null;
  createdAt: Date;
};

/** Most of a client's requests their page loads; the count beside the heading is always the full one. */
export const CLIENT_REQUESTS_LIMIT = 100;

/** Everything the desk shows about one client. */
export type ClientDetail = {
  id: string;
  companyName: string;
  contactName: string;
  /** E.164 */
  phone: string;
  gstin: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  /** The team's own notes. Never shown in the portal. */
  notes: string | null;
  source: ClientSourceId;
  /** The team member who added the client. Null for one that registered itself. */
  createdBy: { name: string } | null;
  status: ClientStatus;
  hasPassword: boolean;
  disabledAt: Date | null;
  invitedAt: Date | null;
  activatedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  /** The primary address first. */
  emails: ClientAddress[];
  /** The newest requests, up to CLIENT_REQUESTS_LIMIT. */
  requests: ClientRequestRow[];
  requestCount: number;
};

/** One client with its addresses and requests, or null when there is no such client. Admins only. */
export async function getClientDetail(id: string): Promise<ClientDetail | null> {
  "use cache: private";
  cacheLife(ADMIN_PAGE_CACHE);
  cacheTag(ADMIN_DATA_TAG);
  if (!isClientId(id)) {
    await requireAdmin();
    return null;
  }

  // The session check, the client, its requests and their count run together. Nothing is
  // returned unless the check passes: it redirects anyone who is not an admin.
  const [, client, requests, requestCount] = await Promise.all([
    requireAdmin(),
    db().client.findUnique({
      where: { id },
      select: {
        id: true,
        companyName: true,
        contactName: true,
        phone: true,
        gstin: true,
        address: true,
        city: true,
        state: true,
        notes: true,
        source: true,
        passwordHash: true,
        disabledAt: true,
        invitedAt: true,
        activatedAt: true,
        lastLoginAt: true,
        createdAt: true,
        createdBy: { select: { name: true } },
        emails: { orderBy: emailOrder, select: { id: true, email: true, isPrimary: true } },
      },
    }),
    db().quoteRequest.findMany({
      where: { clientId: id },
      orderBy: { createdAt: "desc" },
      take: CLIENT_REQUESTS_LIMIT,
      select: {
        id: true,
        reference: true,
        status: true,
        originCity: true,
        destinationCity: true,
        material: true,
        quantityKg: true,
        loadDescription: true,
        dedicated: true,
        viaPortal: true,
        pickupDate: true,
        deliveryDate: true,
        quotedAmount: true,
        createdAt: true,
      },
    }),
    db().quoteRequest.count({ where: { clientId: id } }),
  ]);
  if (!client) return null;

  // The password hash stops here: the page only learns whether there is one.
  const { passwordHash, ...rest } = client;
  const hasPassword = passwordHash !== null;
  return {
    ...rest,
    hasPassword,
    status: clientStatus({ disabledAt: client.disabledAt, hasPassword }),
    requests: requests.map(({ pickupDate, deliveryDate, ...request }) => ({
      ...request,
      pickupDate: pickupDate ? toIsoDate(pickupDate) : null,
      deliveryDate: deliveryDate ? toIsoDate(deliveryDate) : null,
    })),
    requestCount,
  };
}

/** Which of these addresses already belong to a client. */
async function emailsInUse(emails: string[]): Promise<string[]> {
  const rows = await db().clientEmail.findMany({ where: { email: { in: emails } }, select: { email: true } });
  return rows.map((row) => row.email);
}

/**
 * Files a client's earlier requests under them: every request that has no client yet and was
 * sent from one of the client's addresses. Run when the team creates a client or adds an
 * address to one, and when a client sets their first password (which proves the address is
 * theirs). Each request's timeline says so. Returns how many were linked.
 *
 * Not a session-checked function: callers have already established the client.
 */
export async function linkQuotesToClient(clientId: string, authorId: string | null = null): Promise<number> {
  const client = await db().client.findUnique({
    where: { id: clientId },
    select: { companyName: true, emails: { select: { email: true } } },
  });
  if (!client || client.emails.length === 0) return 0;

  return db().$transaction(async (tx) => {
    const quotes = await tx.quoteRequest.findMany({
      where: {
        clientId: null,
        // Addresses on requests are stored lowercase; older ones are matched whatever their case.
        OR: client.emails.map(({ email }) => ({ email: { equals: email, mode: "insensitive" as const } })),
      },
      select: { id: true },
    });
    if (quotes.length === 0) return 0;

    const ids = quotes.map((quote) => quote.id);
    const { count } = await tx.quoteRequest.updateMany({ where: { id: { in: ids }, clientId: null }, data: { clientId } });
    await tx.quoteActivity.createMany({
      data: ids.map((quoteRequestId) => ({
        quoteRequestId,
        authorId,
        type: "CLIENT_CHANGE" as const,
        body: `Filed under client ${client.companyName}: it was sent from one of their email addresses`,
      })),
    });
    return count;
  });
}

export type NewClient = ClientDetailsInput & {
  notes: string | null;
  /** Validated and lowercased, without repeats. The first becomes the primary address. */
  emails: string[];
};

export type CreateClientOutcome =
  | { result: "created"; id: string; companyName: string; emails: string[]; linked: number }
  /** These addresses already belong to a client. Nothing was created. */
  | { result: "email-taken"; emails: string[] };

/**
 * Adds a client from the desk. It has no password yet: the caller emails each address the link
 * that sets one. Requests already sent from these addresses are filed under the client. Admins only.
 */
export async function createClient(input: NewClient): Promise<CreateClientOutcome> {
  const admin = await requireAdmin();
  const { emails, ...details } = input;
  if (emails.length === 0 || emails.length > MAX_CLIENT_EMAILS) throw new Error("A client needs 1 to 10 addresses.");

  const taken = await emailsInUse(emails);
  if (taken.length > 0) return { result: "email-taken", emails: taken };

  let id: string;
  try {
    ({ id } = await db().client.create({
      data: {
        ...details,
        source: "DESK",
        createdById: admin.id,
        emails: { create: emails.map((email, index) => ({ email, isPrimary: index === 0 })) },
      },
      select: { id: true },
    }));
  } catch (error) {
    // Someone added a client with one of these addresses a moment ago.
    if (!isUniqueViolation(error)) throw error;
    const clashing = await emailsInUse(emails);
    return { result: "email-taken", emails: clashing.length > 0 ? clashing : emails };
  }

  const linked = await linkQuotesToClient(id, admin.id);
  return { result: "created", id, companyName: details.companyName, emails, linked };
}

/** Saves a client's company and contact details. Admins only. */
export async function updateClient(id: string, details: ClientDetailsInput): Promise<"updated" | "not-found"> {
  await requireAdmin();
  if (!isClientId(id)) return "not-found";
  const { count } = await db().client.updateMany({ where: { id }, data: details });
  return count === 0 ? "not-found" : "updated";
}

/** Saves the team's own notes about a client. Admins only. */
export async function setClientNotes(id: string, notes: string | null): Promise<"updated" | "not-found"> {
  await requireAdmin();
  if (!isClientId(id)) return "not-found";
  const { count } = await db().client.updateMany({ where: { id }, data: { notes } });
  return count === 0 ? "not-found" : "updated";
}

/**
 * Locks a client's row and reads its addresses, so two people changing them at once cannot
 * leave it with no address, or with none or two marked primary. Null when there is no such client.
 */
async function lockAddresses(tx: Prisma.TransactionClient, clientId: string): Promise<ClientAddress[] | null> {
  const [client] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM clients WHERE id = ${clientId} FOR UPDATE`;
  if (!client) return null;
  return tx.clientEmail.findMany({
    where: { clientId },
    orderBy: emailOrder,
    select: { id: true, email: true, isPrimary: true },
  });
}

export type AddClientEmailOutcome =
  | { result: "added"; linked: number; hasPassword: boolean; disabled: boolean }
  | { result: "not-found" }
  /** Already one of this client's addresses. */
  | { result: "duplicate" }
  /** Belongs to another client. */
  | { result: "taken" }
  | { result: "limit" };

/**
 * Adds an address to a client: it can sign in with it, and gets every email about their
 * requests. Requests already sent from it are filed under the client. Admins only.
 */
export async function addClientEmail(clientId: string, email: string): Promise<AddClientEmailOutcome> {
  const admin = await requireAdmin();
  if (!isClientId(clientId)) return { result: "not-found" };

  let outcome: "added" | "not-found" | "duplicate" | "taken" | "limit";
  try {
    outcome = await db().$transaction(async (tx) => {
      const addresses = await lockAddresses(tx, clientId);
      if (!addresses) return "not-found";
      if (addresses.some((address) => address.email === email)) return "duplicate";
      if (addresses.length >= MAX_CLIENT_EMAILS) return "limit";
      if (await tx.clientEmail.findUnique({ where: { email }, select: { id: true } })) return "taken";
      await tx.clientEmail.create({ data: { clientId, email, isPrimary: addresses.length === 0 } });
      return "added";
    });
  } catch (error) {
    // Another client was given this address in the same moment.
    if (isUniqueViolation(error)) return { result: "taken" };
    throw error;
  }
  if (outcome !== "added") return { result: outcome };

  const [linked, client] = await Promise.all([
    linkQuotesToClient(clientId, admin.id),
    db().client.findUnique({ where: { id: clientId }, select: { passwordHash: true, disabledAt: true } }),
  ]);
  return {
    result: "added",
    linked,
    hasPassword: Boolean(client?.passwordHash),
    disabled: Boolean(client?.disabledAt),
  };
}

export type RemoveClientEmailOutcome =
  /** `promoted` is the address that became the primary, when the primary was the one removed. */
  | { result: "removed"; email: string; promoted: string | null }
  | { result: "not-found" }
  /** A client keeps at least one address: without one nobody can sign in or be written to. */
  | { result: "last" };

/**
 * Takes an address off a client. Anyone signed in with it is signed out, and links emailed to
 * it stop working. If it was the primary, the oldest remaining address takes over. Admins only.
 */
export async function removeClientEmail(clientId: string, emailId: string): Promise<RemoveClientEmailOutcome> {
  await requireAdmin();
  if (!isClientId(clientId) || !isClientId(emailId)) return { result: "not-found" };

  return db().$transaction(async (tx) => {
    const addresses = await lockAddresses(tx, clientId);
    const target = addresses?.find((address) => address.id === emailId);
    if (!addresses || !target) return { result: "not-found" };
    if (addresses.length === 1) return { result: "last" };

    await tx.clientEmail.delete({ where: { id: target.id } });
    await tx.clientSession.deleteMany({ where: { clientId, email: target.email } });
    await tx.clientToken.deleteMany({ where: { clientId, email: target.email } });

    let promoted: string | null = null;
    if (target.isPrimary) {
      const next = addresses.find((address) => address.id !== target.id);
      if (next) {
        await tx.clientEmail.update({ where: { id: next.id }, data: { isPrimary: true } });
        promoted = next.email;
      }
    }
    return { result: "removed", email: target.email, promoted };
  });
}

/** Makes one of a client's addresses the primary: shown first and filled into forms. Admins only. */
export async function setPrimaryClientEmail(
  clientId: string,
  emailId: string,
): Promise<{ result: "updated"; email: string } | { result: "unchanged" } | { result: "not-found" }> {
  await requireAdmin();
  if (!isClientId(clientId) || !isClientId(emailId)) return { result: "not-found" };

  return db().$transaction(async (tx) => {
    const addresses = await lockAddresses(tx, clientId);
    const target = addresses?.find((address) => address.id === emailId);
    if (!target) return { result: "not-found" };
    if (target.isPrimary) return { result: "unchanged" };

    await tx.clientEmail.updateMany({ where: { clientId, isPrimary: true }, data: { isPrimary: false } });
    await tx.clientEmail.update({ where: { id: target.id }, data: { isPrimary: true } });
    return { result: "updated", email: target.email };
  });
}

/**
 * Switches a client's portal account off, or back on. Switched off, it is signed out
 * everywhere, its emailed links stop working and it cannot sign in or ask for a new link. Its
 * requests stay, and the emails about them still go out. Clients are never deleted. Admins only.
 */
export async function setClientAccess(id: string, enabled: boolean): Promise<"updated" | "not-found"> {
  await requireAdmin();
  if (!isClientId(id)) return "not-found";

  const [{ count }] = await db().$transaction([
    db().client.updateMany({ where: { id }, data: { disabledAt: enabled ? null : new Date() } }),
    ...(enabled
      ? []
      : [
          db().clientSession.deleteMany({ where: { clientId: id } }),
          db().clientToken.deleteMany({ where: { clientId: id } }),
        ]),
  ]);
  return count === 0 ? "not-found" : "updated";
}
