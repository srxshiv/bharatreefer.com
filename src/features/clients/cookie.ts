// Kept free of server-only imports so the proxy can read the cookie name too.
// The client portal's sign-in is separate from the team's (src/features/auth/cookie.ts): its
// own cookie, its own sessions table, so one can never stand in for the other.

const isProduction = process.env.NODE_ENV === "production";

/** How long a client's sign-in lasts before they have to sign in again. */
export const CLIENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** The "__Host-" prefix makes browsers refuse the cookie unless it is Secure and host-only. */
export const CLIENT_SESSION_COOKIE = isProduction ? "__Host-br_client" : "br_client";

export const CLIENT_SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProduction,
  sameSite: "lax",
  path: "/",
} as const;

/** Where the portal lives: src/app/client. */
export const CLIENT_HOME = "/client";
export const CLIENT_LOGIN_PATH = "/client/login";
export const CLIENT_REGISTER_PATH = "/client/register";
/** Asks for a password reset link by email. */
export const CLIENT_FORGOT_PASSWORD_PATH = "/client/forgot-password";
/** Where an emailed link lands (a new account's first password, or a reset), with `?token=`. */
export const CLIENT_SET_PASSWORD_PATH = "/client/set-password";
/** Portal pages that work without signing in. */
export const CLIENT_SIGNED_OUT_PATHS: readonly string[] = [
  CLIENT_LOGIN_PATH,
  CLIENT_REGISTER_PATH,
  CLIENT_FORGOT_PASSWORD_PATH,
  CLIENT_SET_PASSWORD_PATH,
];

/** A request in the portal, for links in emails and in the panel. */
export function clientRequestPath(quoteId: string): string {
  return `${CLIENT_HOME}/requests/${quoteId}`;
}
