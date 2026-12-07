import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { siteUrl } from "@/config/site";
import { getSiteContent } from "@/features/content/data";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { CLIENT_FORGOT_PASSWORD_PATH, CLIENT_SET_PASSWORD_PATH } from "./cookie";
import { linkQuotesToClient } from "./data";
import { clientInviteEmail, clientPasswordResetEmail } from "./emails";
import {
  MAX_OPEN_LINKS,
  describeLinkLifetime,
  linkExpiry,
  linkPurposeFor,
  linksToRetire,
  looksLikeToken,
  type ClientLinkPurpose,
  type LinkDelivery,
} from "./link-rules";

// The links emailed to clients: the one that sets a new account's first password (an invite,
// good for days) and the one that replaces a forgotten password (a reset, good for minutes).
// Both land on the same page and do the same thing. Only a hash of each token is stored.

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Emails one of a client's addresses a link to choose the account's password: an invite while
 * the account has none, a reset once it has. Nothing goes to a switched-off client.
 *
 * `by` says who asked. "self" is the forms anyone can fill in: at the limit of open links it
 * sends nothing, so they cannot be used to flood an inbox. "desk" is a team member: the oldest
 * open links make room, so resending always works.
 *
 * Never throws: a mail outage or a database error comes back as "failed".
 */
export async function sendClientLink(
  clientId: string,
  email: string,
  { by }: { by: "desk" | "self" },
): Promise<LinkDelivery> {
  try {
    const address = await db().clientEmail.findFirst({
      where: { clientId, email },
      select: {
        client: { select: { companyName: true, source: true, passwordHash: true, disabledAt: true } },
      },
    });
    if (!address || address.client.disabledAt) return { status: "unavailable", email };

    const { companyName, source, passwordHash } = address.client;
    const purpose = linkPurposeFor({ hasPassword: passwordHash !== null });
    const now = new Date();

    const open = await db().clientToken.findMany({
      where: { clientId, email, expiresAt: { gt: now } },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (by === "self" && open.length >= MAX_OPEN_LINKS) {
      console.warn(`[client] Link for ${email} not sent: ${open.length} links are already open.`);
      return { status: "too-many", email };
    }
    const retired = open.slice(0, linksToRetire(open.length)).map((link) => link.id);

    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashToken(token);
    await db().$transaction([
      // Links that ran out, anyone's, are cleared in passing, along with the ones making room.
      db().clientToken.deleteMany({ where: { OR: [{ expiresAt: { lte: now } }, { id: { in: retired } }] } }),
      db().clientToken.create({
        data: { tokenHash, clientId, email, purpose, expiresAt: linkExpiry(purpose, now) },
      }),
    ]);

    const url = `${siteUrl}${CLIENT_SET_PASSWORD_PATH}?token=${token}`;
    const { business } = await getSiteContent();
    const validFor = describeLinkLifetime(purpose);
    const outcome = await sendEmail({
      to: email,
      ...(purpose === "INVITE"
        ? clientInviteEmail({
            brand: business.name,
            companyName,
            email,
            url,
            validFor,
            selfRegistered: source === "SELF",
            newLinkUrl: `${siteUrl}${CLIENT_FORGOT_PASSWORD_PATH}`,
          })
        : clientPasswordResetEmail({ brand: business.name, companyName, email, url, validFor })),
    });

    if (outcome.status === "failed") {
      console.error(`[email] Client portal link to ${email} failed: ${outcome.reason}`);
      // Nobody received this link, so it should not count towards the address's open ones.
      await db().clientToken.deleteMany({ where: { tokenHash } });
      return { status: "failed", email, reason: outcome.reason };
    }
    if (outcome.status === "skipped") {
      // Email is not set up locally, so print the link to let the flow be tried anyway.
      if (process.env.NODE_ENV !== "production") {
        console.info(`[client] ${purpose === "INVITE" ? "Invite" : "Reset"} link for ${email}: ${url}`);
      }
      return { status: "skipped", email, purpose };
    }
    if (purpose === "INVITE") {
      await db().client.updateMany({ where: { id: clientId }, data: { invitedAt: now } });
    }
    return { status: "sent", email, purpose };
  } catch (error) {
    console.error(`[client] Could not send a portal link to ${email}`, error);
    return { status: "failed", email, reason: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * For the forms anyone can use (forgot password, registering an address that already has an
 * account): emails the address its link if it belongs to a client that can use the portal, and
 * does nothing otherwise. Runs after the response is sent, so neither the reply nor its timing
 * tells the visitor whether the address has an account. Never throws.
 */
export async function sendLinkToAddress(email: string): Promise<void> {
  try {
    const address = await db().clientEmail.findUnique({ where: { email }, select: { clientId: true } });
    if (address) await sendClientLink(address.clientId, email, { by: "self" });
  } catch (error) {
    console.error("[client] Could not send a portal link", error);
  }
}

/** A link that still works: whose account it opens, and as which address. */
export type ClientLink = {
  clientId: string;
  companyName: string;
  /** The address the link was sent to. Using it signs this address in. */
  email: string;
  purpose: ClientLinkPurpose;
};

/**
 * The account an emailed link belongs to, or null if the link is unknown, used or expired, the
 * client is switched off, or the address has since been taken off the account.
 */
export async function findClientLink(token: unknown): Promise<ClientLink | null> {
  if (!looksLikeToken(token)) return null;

  const link = await db().clientToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      email: true,
      purpose: true,
      expiresAt: true,
      client: {
        select: { id: true, companyName: true, disabledAt: true, emails: { select: { email: true } } },
      },
    },
  });
  if (!link || link.expiresAt.getTime() <= Date.now() || link.client.disabledAt) return null;
  if (!link.client.emails.some((address) => address.email === link.email)) return null;
  return { clientId: link.client.id, companyName: link.client.companyName, email: link.email, purpose: link.purpose };
}

/**
 * Sets the account's password from an emailed link. The link stops working, and so do the
 * account's other open links and its sign-ins on every device. The first time, the account
 * becomes active. Requests already sent from the client's addresses are filed under it: opening
 * the link proved the address is theirs. Null if the link was used or expired in the meantime.
 */
export async function redeemClientLink(
  token: unknown,
  passwordHash: string,
): Promise<{ clientId: string; email: string } | null> {
  const link = await findClientLink(token);
  if (!link || !looksLikeToken(token)) return null;

  const now = new Date();
  const redeemed = await db().$transaction(async (tx) => {
    // Deleting the link claims it: if it is submitted twice at once, only one delete finds it.
    const claimed = await tx.clientToken.deleteMany({
      where: { tokenHash: hashToken(token), clientId: link.clientId, expiresAt: { gt: now } },
    });
    if (claimed.count === 0) return false;

    // Not for a client switched off since the page was opened.
    const saved = await tx.client.updateMany({ where: { id: link.clientId, disabledAt: null }, data: { passwordHash } });
    if (saved.count === 0) return false;

    await tx.client.updateMany({ where: { id: link.clientId, activatedAt: null }, data: { activatedAt: now } });
    await tx.clientToken.deleteMany({ where: { clientId: link.clientId } });
    await tx.clientSession.deleteMany({ where: { clientId: link.clientId } });
    return true;
  });
  if (!redeemed) return null;

  try {
    await linkQuotesToClient(link.clientId);
  } catch (error) {
    // The password is saved either way; the team can still link the requests by hand.
    console.error("[client] Could not link earlier requests to the client", error);
  }
  return { clientId: link.clientId, email: link.email };
}
