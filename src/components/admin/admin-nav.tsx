"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { PendingHint } from "./pending-hint";

const SECTIONS = ["/desk/fleet", "/desk/clients", "/desk/site", "/desk/team", "/desk/account"];

const LINKS = [
  {
    href: "/desk",
    label: "Requests",
    // Everything else: the inbox, a request, a new request.
    match: (path: string) => !SECTIONS.some((section) => path.startsWith(section)),
  },
  { href: "/desk/fleet", label: "Fleet", match: (path: string) => path.startsWith("/desk/fleet") },
  // The client accounts and their portal access. Staff only meet clients in the request form's picker.
  { href: "/desk/clients", label: "Clients", adminOnly: true, match: (path: string) => path.startsWith("/desk/clients") },
  { href: "/desk/site", label: "Website", adminOnly: true, match: (path: string) => path.startsWith("/desk/site") },
  { href: "/desk/team", label: "Team", adminOnly: true, match: (path: string) => path.startsWith("/desk/team") },
  { href: "/desk/account", label: "Account", match: (path: string) => path.startsWith("/desk/account") },
];

/**
 * The panel's sections. Staff do not see the ones only admins can open. `waitingAsks` is how
 * many truck requests wait for an admin, shown on the Fleet link.
 */
export function AdminNav({ isAdmin, waitingAsks = 0 }: { isAdmin: boolean; waitingAsks?: number }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Admin"
      className="-mx-5 w-[calc(100%+2.5rem)] overflow-x-auto border-t border-frost-200 px-3 sm:-mx-8 sm:w-[calc(100%+4rem)] sm:px-6 md:mx-0 md:w-auto md:overflow-visible md:border-0 md:px-0"
    >
      <ul className="flex h-12 items-center gap-1 text-sm font-medium md:h-16">
        {LINKS.filter((link) => isAdmin || !link.adminOnly).map((link) => {
          const active = link.match(pathname);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                prefetch
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-9 items-center rounded-md px-3 transition-colors",
                  active ? "bg-navy-900 text-white shadow-sm" : "text-ink-600 hover:bg-navy-50 hover:text-ink-950",
                )}
              >
                {link.label}
                {link.href === "/desk/fleet" && waitingAsks > 0 ? (
                  <span
                    className={cn(
                      "ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-xs font-semibold",
                      active ? "bg-white text-navy-900" : "bg-saffron-500 text-white",
                    )}
                  >
                    {waitingAsks}
                    <span className="sr-only"> truck {waitingAsks === 1 ? "request" : "requests"} waiting</span>
                  </span>
                ) : null}
                <PendingHint />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const SITE_LINKS: Array<{ href: string; label: string; beta?: boolean }> = [
  { href: "/desk/site", label: "Business details" },
  { href: "/desk/site/sections", label: "Sections" },
  { href: "/desk/site/content", label: "Page text" },
  { href: "/desk/site/temperature", label: "Temperature bands" },
  { href: "/desk/site/fleet", label: "Fleet and photos" },
  { href: "/desk/site/routes", label: "Routes", beta: true },
];

export function SiteNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Website settings" className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
      <ul className="flex gap-1.5 pb-1 whitespace-nowrap">
        {SITE_LINKS.map((link) => {
          const active = pathname === link.href;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                prefetch
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium transition-colors",
                  active
                    ? "border-navy-900 bg-navy-900 text-white"
                    : "border-frost-300 bg-surface text-ink-700 hover:border-ink-400",
                )}
              >
                {link.label}
                {link.beta ? (
                  <span
                    className={cn(
                      "ml-1.5 rounded px-1 py-px text-[0.65rem] font-semibold tracking-wide uppercase",
                      active ? "bg-white/15 text-ice-200" : "bg-saffron-50 text-saffron-600",
                    )}
                  >
                    Beta
                  </span>
                ) : null}
                <PendingHint />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
