import "server-only";
import { db } from "@/lib/db";
import { recipientList } from "@/lib/email";

/**
 * Who an email about a request goes to. A request that belongs to a client goes to every
 * address on the client's account (the primary first), plus the address on the request itself
 * if it is another one; any other request goes to its own address. Empty when there is nobody
 * to write to. A switched-off client still gets the emails about loads already under way.
 */
export async function quoteRecipients(quote: { email: string | null; clientId: string | null }): Promise<string[]> {
  const own = quote.email ? [quote.email] : [];
  if (!quote.clientId) return recipientList(own);
  const emails = await db().clientEmail.findMany({
    where: { clientId: quote.clientId },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { email: true },
  });
  return recipientList([...emails.map((row) => row.email), ...own]);
}

/** The same, read by the request's id. Empty when the request no longer exists. */
export async function recipientsForQuote(quoteId: string): Promise<string[]> {
  const quote = await db().quoteRequest.findUnique({ where: { id: quoteId }, select: { email: true, clientId: true } });
  return quote ? quoteRecipients(quote) : [];
}

/**
 * The client an email address belongs to, if that client can use the portal (not switched
 * off, and if self-registered, confirmed). A request sent from the website with one of a client's addresses is filed under them.
 */
export async function findActiveClientIdByEmail(email: string): Promise<string | null> {
  const row = await db().clientEmail.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { client: { select: { id: true, disabledAt: true, source: true, activatedAt: true } } },
  });
  if (!row || row.client.disabledAt) return null;
  // Anyone can register a company against any address. Until the address's owner proves it is
  // theirs by setting the password from the emailed link, requests sent from it are not filed
  // under a company name nobody has confirmed. Clients the team created are trusted at once.
  if (row.client.source === "SELF" && !row.client.activatedAt) return null;
  return row.client.id;
}
