import { CLIENT_HOME, CLIENT_SIGNED_OUT_PATHS } from "./cookie";

// Kept free of server-only imports: the rule is a plain function that tests can call.

/**
 * Where a client lands after signing in: the portal page they were sent away from (the proxy
 * puts it in `?next=`), or the portal's home. Only a path inside the portal is honoured, so a
 * crafted link cannot use the sign-in page to send someone to another site, or to the desk.
 */
export function clientDestination(next: string | null | undefined): string {
  if (!next || !next.startsWith(`${CLIENT_HOME}/`)) return CLIENT_HOME;
  // Backslashes and control characters are how browsers get talked into reading a path as a host.
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return CLIENT_HOME;

  let url: URL;
  try {
    url = new URL(next, "http://portal.invalid");
  } catch {
    return CLIENT_HOME;
  }
  // Resolving it catches "/client/../desk", which starts like a portal path and is not one.
  if (url.origin !== "http://portal.invalid" || !url.pathname.startsWith(`${CLIENT_HOME}/`)) return CLIENT_HOME;
  // Back to a signed-out page would only bounce them to the home page again.
  if (CLIENT_SIGNED_OUT_PATHS.includes(url.pathname)) return CLIENT_HOME;
  return url.pathname + url.search;
}

/** The same, read from the sign-in page's own address, which the browser sends as the referer. */
export function clientDestinationFromReferer(referer: string | null): string {
  if (!referer) return CLIENT_HOME;
  try {
    return clientDestination(new URL(referer).searchParams.get("next"));
  } catch {
    return CLIENT_HOME;
  }
}
