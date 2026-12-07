"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { PendingHint } from "@/components/admin/pending-hint";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { cn } from "@/lib/cn";

const LINKS = [
  { href: CLIENT_HOME, label: "Overview", match: (path: string) => path === CLIENT_HOME },
  { href: `${CLIENT_HOME}/requests`, label: "Requests", match: (path: string) => path.startsWith(`${CLIENT_HOME}/requests`) },
  // Shortened on phones so the four links fit a 360px screen without scrolling.
  { href: `${CLIENT_HOME}/new`, label: "New request", short: "New", add: true, match: (path: string) => path.startsWith(`${CLIENT_HOME}/new`) },
  { href: `${CLIENT_HOME}/account`, label: "Account", match: (path: string) => path.startsWith(`${CLIENT_HOME}/account`) },
];

/**
 * The portal's sections. Each link fetches its whole page, data included, as soon as the
 * portal loads, so switching between them is instant.
 */
export function PortalNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Client portal"
      className="-mx-5 w-[calc(100%+2.5rem)] overflow-x-auto border-t border-frost-200 px-3 sm:-mx-8 sm:w-[calc(100%+4rem)] sm:px-6 md:mx-0 md:w-auto md:overflow-visible md:border-0 md:px-0"
    >
      <ul className="flex h-12 items-center gap-1 text-sm font-medium md:h-16">
        {LINKS.map((link) => {
          const active = link.match(pathname);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                prefetch
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-9 items-center gap-1.5 rounded-md px-3 whitespace-nowrap transition-colors",
                  active ? "bg-navy-900 text-white shadow-sm" : "text-ink-600 hover:bg-navy-50 hover:text-ink-950",
                )}
              >
                {link.add ? <Plus aria-hidden="true" className="size-4" /> : null}
                {link.short ? (
                  <>
                    <span aria-hidden="true" className="sm:hidden">
                      {link.short}
                    </span>
                    <span className="sr-only sm:not-sr-only">{link.label}</span>
                  </>
                ) : (
                  link.label
                )}
                <PendingHint />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
