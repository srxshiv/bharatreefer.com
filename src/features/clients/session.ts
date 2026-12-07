import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cacheLife, cacheTag, refresh, updateTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import {
  CLIENT_LOGIN_PATH,
  CLIENT_SESSION_COOKIE,
  CLIENT_SESSION_COOKIE_OPTIONS,
  CLIENT_SESSION_TTL_MS,
} from "./cookie";
import type { PortalClient } from "./types";

// The client portal's sign-in. It mirrors the team's (src/features/auth/session.ts) but shares
// nothing with it: another cookie, another table, so a client's session can never open the
// desk and a team member's can never open a client's portal.

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * How long a browser may reuse portal pages it already has (or prefetched) before asking the
 * server again. Any save clears them at once, so this only delays changes made elsewhere, such
 * as the desk allotting a truck. 30 seconds is the shortest Next.js allows for prefetched
 * pages to stay usable.
 */
export const CLIENT_PAGE_CACHE = { stale: 30, revalidate: 300, expire: 3600 } as const;

/**
 * Tag on every privately cached portal read. Portal saves expire it with `updateTag`, so the
 * page they refresh shows the change instead of the cached data from before it.
 */
export const CLIENT_DATA_TAG = "client-data";

/**
 * Call from a Server Action after it changes what the portal shows. Expires the privately
 * cached reads so the refreshed page shows the change, and clears the pages the browser kept
 * or prefetched.
 */
export function refreshClientData() {
  updateTag(CLIENT_DATA_TAG);
  refresh();
}

/**
 * Signs a client in on this browser as one of their addresses: stores a session, sets its
 * cookie and notes the sign-in. Call from a Server Action.
 */
export async function createClientSession(clientId: string, email: string): Promise<void> {
  const store = await cookies();
  const previous = store.get(CLIENT_SESSION_COOKIE)?.value;
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CLIENT_SESSION_TTL_MS);

  await db().$transaction([
    // The sign-in this browser had before is replaced, and the client's sessions that ran out
    // are of no use to anyone: clearing both keeps the table small.
    db().clientSession.deleteMany({
      where: {
        OR: [{ clientId, expiresAt: { lte: now } }, ...(previous ? [{ tokenHash: hashToken(previous) }] : [])],
      },
    }),
    db().clientSession.create({ data: { tokenHash: hashToken(token), clientId, email, expiresAt } }),
    db().client.update({ where: { id: clientId }, data: { lastLoginAt: now } }),
  ]);
  store.set(CLIENT_SESSION_COOKIE, token, { ...CLIENT_SESSION_COOKIE_OPTIONS, expires: expiresAt });
}

/**
 * The signed-in client, or null. Checked against the database on every request, so a session
 * that was signed out or expired stops working immediately, and so does one whose client was
 * switched off or whose address was taken off the account.
 *
 * Cached privately: the result is never stored on the server, only kept by this browser with
 * the pages that used it. That is what lets the portal's pages be prefetched whole, data
 * included, so switching between them is instant.
 */
export async function getClient(): Promise<PortalClient | null> {
  "use cache: private";
  cacheLife(CLIENT_PAGE_CACHE);
  // The client's own details are part of the result, so saving them has to expire it too.
  cacheTag(CLIENT_DATA_TAG);

  const token = (await cookies()).get(CLIENT_SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await db().clientSession.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      email: true,
      expiresAt: true,
      client: {
        select: {
          id: true,
          companyName: true,
          contactName: true,
          phone: true,
          disabledAt: true,
          emails: {
            orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
            select: { email: true },
          },
        },
      },
    },
  });
  if (!session || session.expiresAt.getTime() <= Date.now() || session.client.disabledAt) return null;

  const emails = session.client.emails.map((row) => row.email);
  // The address was removed from the account after this browser signed in with it.
  if (!emails.includes(session.email)) return null;

  const { id, companyName, contactName, phone } = session.client;
  return { id, companyName, contactName, phone, email: session.email, emails };
}

/** The signed-in client. Sends anyone else to the portal's sign-in page. */
export async function requireClient(): Promise<PortalClient> {
  const client = await getClient();
  if (!client) redirect(CLIENT_LOGIN_PATH);
  return client;
}

/** Signs out the current browser. Call from a Server Action. */
export async function destroyClientSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(CLIENT_SESSION_COOKIE)?.value;
  if (token) await db().clientSession.deleteMany({ where: { tokenHash: hashToken(token) } });
  // Overwritten rather than deleted: a "__Host-" cookie is only accepted with the Secure flag.
  store.set(CLIENT_SESSION_COOKIE, "", { ...CLIENT_SESSION_COOKIE_OPTIONS, maxAge: 0 });
}

/** Signs a client out everywhere, optionally keeping the current browser signed in. */
export async function destroyAllClientSessions(clientId: string, keepCurrent = false): Promise<void> {
  const token = keepCurrent ? (await cookies()).get(CLIENT_SESSION_COOKIE)?.value : undefined;
  await db().clientSession.deleteMany({
    where: { clientId, ...(token ? { tokenHash: { not: hashToken(token) } } : {}) },
  });
}
