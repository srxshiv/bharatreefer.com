// The rules for the links emailed to clients, kept apart from the code that stores and sends
// them (./tokens.ts) so they are plain functions that tests can call.

/** What an emailed link is for. Matches `ClientTokenPurpose` in the schema. */
export type ClientLinkPurpose = "INVITE" | "RESET";

/** What became of one link the site tried to email. */
export type LinkDelivery =
  | { status: "sent"; email: string; purpose: ClientLinkPurpose }
  /** Email is not set up, so nothing went out. Outside production the link is in the server log. */
  | { status: "skipped"; email: string; purpose: ClientLinkPurpose }
  | { status: "failed"; email: string; reason: string }
  /** The address already has as many open links as it may. */
  | { status: "too-many"; email: string }
  /** Not one of the client's addresses, or the client is switched off. */
  | { status: "unavailable"; email: string };

/** How long the link that sets a new account's first password works. */
export const INVITE_LINK_DAYS = 7;
/** How long a link that replaces a forgotten password works. */
export const RESET_LINK_MINUTES = 30;

/** Links one address may have open at once, so the forms cannot be used to flood an inbox. */
export const MAX_OPEN_LINKS = 5;

/**
 * Which link an account gets. Until it has a password there is nothing to reset, so it is
 * invited (again); once it has one, the link is a reset and runs out quickly.
 */
export function linkPurposeFor(account: { hasPassword: boolean }): ClientLinkPurpose {
  return account.hasPassword ? "RESET" : "INVITE";
}

export function linkLifetimeMs(purpose: ClientLinkPurpose): number {
  return purpose === "INVITE" ? INVITE_LINK_DAYS * 24 * 60 * 60_000 : RESET_LINK_MINUTES * 60_000;
}

/** When a link made at `now` stops working. */
export function linkExpiry(purpose: ClientLinkPurpose, now: Date): Date {
  return new Date(now.getTime() + linkLifetimeMs(purpose));
}

/** "7 days" or "30 minutes", for the email and the messages around it. */
export function describeLinkLifetime(purpose: ClientLinkPurpose): string {
  return purpose === "INVITE" ? `${INVITE_LINK_DAYS} days` : `${RESET_LINK_MINUTES} minutes`;
}

/**
 * Whether a string could be one of our tokens (32 random bytes as base64url, 43 characters).
 * Anything else is not worth a database lookup.
 */
export function looksLikeToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

/**
 * How many of an address's open links have to go to make room for one more: none while it is
 * under the limit, otherwise enough of the oldest to end up exactly at it.
 */
export function linksToRetire(open: number): number {
  return Math.max(0, open - (MAX_OPEN_LINKS - 1));
}
