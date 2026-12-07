import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "@/features/auth/cookie";
import { CLIENT_SESSION_COOKIE } from "@/features/clients/cookie";
import { proxy } from "./proxy";

const ORIGIN = "https://bharatreefer.com";

function visit(path: string, { method = "GET", cookie }: { method?: string; cookie?: string } = {}) {
  return proxy(
    new NextRequest(`${ORIGIN}${path}`, { method, headers: cookie ? { cookie: `${cookie}=token` } : undefined }),
  );
}

/** Where a response redirects to, as path and query. Null when the request was let through. */
function redirectOf(response: Response): string | null {
  const location = response.headers.get("location");
  if (!location) return null;
  const url = new URL(location);
  return url.pathname + url.search;
}

describe("proxy: the client portal", () => {
  it("sends a signed-out visitor to the portal's sign-in page, remembering the page", () => {
    expect(redirectOf(visit("/client/requests"))).toBe("/client/login?next=%2Fclient%2Frequests");
    expect(redirectOf(visit("/client/requests/abc?tab=trucks"))).toBe(
      "/client/login?next=%2Fclient%2Frequests%2Fabc%3Ftab%3Dtrucks",
    );
  });

  it("does not add a page to return to for the portal's home", () => {
    expect(redirectOf(visit("/client"))).toBe("/client/login");
  });

  it("lets the signed-out pages through", () => {
    for (const path of ["/client/login", "/client/register", "/client/forgot-password", "/client/set-password?token=abc"]) {
      expect(redirectOf(visit(path)), path).toBeNull();
    }
  });

  it("lets a visitor with the portal's cookie through", () => {
    expect(redirectOf(visit("/client/requests", { cookie: CLIENT_SESSION_COOKIE }))).toBeNull();
  });

  it("does not take a desk sign-in for a portal one, or the other way round", () => {
    expect(redirectOf(visit("/client/requests", { cookie: SESSION_COOKIE }))).toBe(
      "/client/login?next=%2Fclient%2Frequests",
    );
    expect(redirectOf(visit("/desk/fleet", { cookie: CLIENT_SESSION_COOKIE }))).toBe("/desk/login?next=%2Fdesk%2Ffleet");
  });

  it("leaves Server Actions to check the session themselves", () => {
    expect(redirectOf(visit("/client/account", { method: "POST" }))).toBeNull();
  });
});

describe("proxy: the desk", () => {
  it("still sends a signed-out visitor to the desk's sign-in page", () => {
    expect(redirectOf(visit("/desk"))).toBe("/desk/login");
    expect(redirectOf(visit("/desk/clients/abc"))).toBe("/desk/login?next=%2Fdesk%2Fclients%2Fabc");
  });

  it("still lets the signed-out pages, a signed-in visitor and Server Actions through", () => {
    expect(redirectOf(visit("/desk/login"))).toBeNull();
    expect(redirectOf(visit("/desk/reset-password?token=abc"))).toBeNull();
    expect(redirectOf(visit("/desk/team", { cookie: SESSION_COOKIE }))).toBeNull();
    expect(redirectOf(visit("/desk/team", { method: "POST" }))).toBeNull();
  });
});
