import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, PANEL_HOME, SESSION_COOKIE, SIGNED_OUT_PATHS } from "@/features/auth/cookie";
import {
  CLIENT_HOME,
  CLIENT_LOGIN_PATH,
  CLIENT_SESSION_COOKIE,
  CLIENT_SIGNED_OUT_PATHS,
} from "@/features/clients/cookie";

/** The two signed-in areas. Each has its own cookie, sign-in page and pages that need neither. */
const DESK = { home: PANEL_HOME, login: LOGIN_PATH, cookie: SESSION_COOKIE, open: SIGNED_OUT_PATHS };
const PORTAL = {
  home: CLIENT_HOME,
  login: CLIENT_LOGIN_PATH,
  cookie: CLIENT_SESSION_COOKIE,
  open: CLIENT_SIGNED_OUT_PATHS,
};

/**
 * Sends visitors without a session cookie to the sign-in page before any page of the desk or
 * of the client portal renders. This is only a fast first check: every page, action and
 * export verifies the session against the database itself.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const area = pathname === CLIENT_HOME || pathname.startsWith(`${CLIENT_HOME}/`) ? PORTAL : DESK;

  if (area.open.includes(pathname) || request.cookies.has(area.cookie)) {
    return NextResponse.next();
  }
  // Server Actions are POSTs to the page they are on. A plain redirect here breaks them ("an
  // unexpected response was received", the error page): Sign out, or a save, from a tab whose
  // session has expired. They check the session themselves and redirect to sign in properly.
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  const login = new URL(area.login, request.url);
  // Kept so that signing in lands on the page that was asked for.
  if (pathname !== area.home) login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/desk/:path*", "/client/:path*"],
};
