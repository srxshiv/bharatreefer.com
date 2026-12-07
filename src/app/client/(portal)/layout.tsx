import { Suspense } from "react";
import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import { NavigationProgress } from "@/components/admin/navigation-progress";
import { RefreshWhenVisible } from "@/components/admin/refresh-when-visible";
import { SignOutButton } from "@/components/admin/sign-out-button";
import { PortalNav } from "@/components/portal/portal-nav";
import { Logo } from "@/components/site/logo";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { clientLogout } from "@/features/clients/portal-actions";
import { getClient } from "@/features/clients/session";
import { getSiteContent } from "@/features/content/data";
import { formatIndianMobile } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";

async function BrandLogo() {
  const { business } = await getSiteContent();
  return <Logo name={business.name} priority className="h-8 sm:h-10 lg:h-10" />;
}

/** Whose portal this is: the company, with the address this browser signed in with beneath on wide screens. */
async function SignedInAs() {
  const client = await getClient();
  if (!client) return null;
  return (
    <span className="hidden max-w-56 min-w-0 text-right leading-tight lg:block" title={`Signed in as ${client.email}`}>
      <span className="block truncate text-sm font-medium text-ink-950">{client.companyName}</span>
      <span className="hidden truncate text-xs text-ink-500 xl:block">{client.email}</span>
    </span>
  );
}

/** Always one tap from a person: the desk's number and WhatsApp under every page. */
async function HelpLine() {
  const { business } = await getSiteContent();
  return (
    <div className="shell flex flex-col gap-2 py-5 text-sm text-ink-500 sm:flex-row sm:items-center sm:justify-between">
      <p>
        {business.name} client portal ·{" "}
        <Link href="/" className="font-medium text-ice-700 underline-offset-4 hover:underline">
          Back to the website
        </Link>
      </p>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>Need a hand?</span>
        <a href={`tel:${business.phone}`} className="inline-flex items-center gap-1.5 font-mono font-medium text-ink-950 hover:text-ice-700">
          <Phone aria-hidden="true" className="size-4 text-ice-600" />
          {formatIndianMobile(business.phone)}
        </a>
        {business.whatsapp ? (
          <a
            href={whatsappLink(business.whatsapp, "Hello, I have a question about my client portal.")}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-medium text-ink-950 hover:text-ice-700"
          >
            <MessageCircle aria-hidden="true" className="size-4 text-ice-600" />
            WhatsApp
          </a>
        ) : null}
      </p>
    </div>
  );
}

/**
 * The frame around every signed-in page of the client portal: the header with its sections,
 * the page, and the help line. It reads nothing private itself; each page and each data
 * function checks the session (see src/features/portal/data.ts).
 */
export default function PortalLayout({ children }: LayoutProps<"/client">) {
  return (
    <div className="flex flex-1 flex-col">
      <Suspense fallback={null}>
        {/* The desk's bar, following the portal's own links. */}
        <NavigationProgress area={CLIENT_HOME} />
      </Suspense>
      {/* Back on this tab after a while: fetch the page again, so a truck allotted meanwhile shows. */}
      <RefreshWhenVisible />
      <a
        href="#portal-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-navy-900 focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to the page
      </a>
      <header className="border-t-[3px] border-b border-t-navy-900 border-b-frost-200 bg-surface">
        {/* Phones: logo and account actions on top, the section links in a row beneath. */}
        <div className="shell flex flex-wrap items-center gap-x-3 sm:gap-x-6">
          <Link href={CLIENT_HOME} className="flex h-16 shrink-0 items-center gap-2.5 rounded-md sm:gap-3">
            <Suspense fallback={null}>
              <BrandLogo />
            </Suspense>
            <span className="caption rounded bg-navy-900 px-1.5 py-0.5 whitespace-nowrap text-white">Client portal</span>
          </Link>

          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-3 md:order-last">
            <Suspense fallback={null}>
              <SignedInAs />
            </Suspense>
            <ThemeToggle className="size-9" />
            <form action={clientLogout}>
              <SignOutButton className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-ink-500 transition-colors hover:bg-frost-100 hover:text-ink-950" />
            </form>
          </div>

          {/* The links mark the current page from the address, which a request's page only has
              at request time: without the boundary that page could not be prerendered. */}
          <Suspense fallback={<div className="h-12 w-full md:h-16 md:w-auto" />}>
            <PortalNav />
          </Suspense>
        </div>
      </header>

      <main id="portal-main" className="shell flex-1 py-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-frost-200 bg-surface/60">
        <Suspense fallback={<div className="h-16" />}>
          <HelpLine />
        </Suspense>
      </footer>
    </div>
  );
}
