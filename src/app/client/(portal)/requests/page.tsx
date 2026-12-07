import type { Metadata } from "next";
import Form from "next/form";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { IntentLink } from "@/components/admin/intent-link";
import { card, input, primaryButton, secondaryButton } from "@/components/admin/ui";
import { FirstRequest, NewRequestLink } from "@/components/portal/first-request";
import { countOf } from "@/components/portal/format";
import { RequestRow } from "@/components/portal/request-row";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { getSiteContent } from "@/features/content/data";
import { listPortalRequests } from "@/features/portal/data";
import {
  DEFAULT_PORTAL_FILTERS,
  MAX_SEARCH_LENGTH,
  PORTAL_PAGE_SIZE,
  PORTAL_TABS,
  TAB_LABELS,
  isNarrowed,
  parsePortalFilters,
  portalQuery,
  tabSlug,
  type PortalFilters,
} from "@/features/portal/filters";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Requests",
};

// Renders complete on the server (one round trip): no skeleton flash.
export const instant = false;

const LIST = `${CLIENT_HOME}/requests`;

const href = (filters: PortalFilters) => `${LIST}${portalQuery(filters)}`;

function Pagination({ filters, total, pageCount, shown }: { filters: PortalFilters; total: number; pageCount: number; shown: number }) {
  if (total === 0) return null;
  const first = (filters.page - 1) * PORTAL_PAGE_SIZE + 1;
  const step = cn(secondaryButton, "h-10 px-3");
  const off = "pointer-events-none opacity-45";
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-500">
      <p>
        {shown > 0 ? `${first} to ${first + shown - 1} of ${countOf(total, "request")}` : countOf(total, "request")}
      </p>
      {pageCount > 1 ? (
        <div className="flex items-center gap-2">
          {filters.page > 1 ? (
            <IntentLink href={href({ ...filters, page: filters.page - 1 })} className={step}>
              <ChevronLeft aria-hidden="true" className="size-4" />
              Newer
            </IntentLink>
          ) : (
            <span aria-hidden="true" className={cn(step, off)}>
              <ChevronLeft className="size-4" />
              Newer
            </span>
          )}
          <span className="px-1 font-mono text-xs">
            Page {Math.min(filters.page, pageCount)} of {pageCount}
          </span>
          {filters.page < pageCount ? (
            <IntentLink href={href({ ...filters, page: filters.page + 1 })} className={step}>
              Older
              <ChevronRight aria-hidden="true" className="size-4" />
            </IntentLink>
          ) : (
            <span aria-hidden="true" className={cn(step, off)}>
              Older
              <ChevronRight className="size-4" />
            </span>
          )}
        </div>
      ) : null}
    </nav>
  );
}

/** Every request of the client's, newest first: tabs by status, a search, ten to a page. */
export default async function RequestsPage({ searchParams }: PageProps<"/client/requests">) {
  const filters = parsePortalFilters(await searchParams);
  const [list, { bands }] = await Promise.all([listPortalRequests(filters), getSiteContent()]);
  const { rows, total, pageCount, counts } = list;
  const none = counts.ALL === 0 && filters.q === "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink-950">Requests</h1>
          <p className="mt-1 text-sm text-ink-500">Every quote request and booking on your account, newest first.</p>
        </div>
        {none ? null : <NewRequestLink />}
      </div>

      {none ? (
        <FirstRequest />
      ) : (
        <>
          <div className="space-y-3">
            <nav aria-label="Status" className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
              <ul className="flex gap-1.5 pb-1 whitespace-nowrap">
                {PORTAL_TABS.map((tab) => {
                  const active = filters.status === tab;
                  return (
                    <li key={tab}>
                      <IntentLink
                        href={href({ ...filters, status: tab, page: 1 })}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors",
                          active
                            ? "border-navy-900 bg-navy-900 text-white"
                            : "border-frost-300 bg-surface text-ink-700 hover:border-ink-400",
                        )}
                      >
                        {TAB_LABELS[tab]}
                        <span className={cn("font-mono text-xs", active ? "text-white/80" : "text-ink-500")}>{counts[tab]}</span>
                      </IntentLink>
                    </li>
                  );
                })}
              </ul>
            </nav>

            {/* Keyed on the filters, so the box shows the search in force after a link changes it. */}
            <Form key={portalQuery(filters)} action={LIST} className="flex flex-wrap items-center gap-2">
              {filters.status !== "ALL" ? <input type="hidden" name="status" value={tabSlug(filters.status)} /> : null}
              <div className="relative min-w-0 flex-1 basis-56">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-500" />
                <input
                  type="search"
                  name="q"
                  defaultValue={filters.q}
                  aria-label="Search your requests"
                  placeholder="Search a reference or a city"
                  maxLength={MAX_SEARCH_LENGTH}
                  className={cn(input, "h-10 pl-9")}
                />
              </div>
              <button type="submit" className={cn(primaryButton, "h-10")}>
                Search
              </button>
              {filters.q ? (
                <IntentLink href={href({ ...filters, q: "", page: 1 })} className={cn(secondaryButton, "h-10 px-3")}>
                  <X aria-hidden="true" className="size-4" />
                  Clear
                </IntentLink>
              ) : null}
            </Form>
          </div>

          {rows.length > 0 ? (
            <ul className={cn(card, "divide-y divide-frost-200 overflow-hidden")}>
              {rows.map((request) => (
                <RequestRow key={request.id} request={request} bands={bands} />
              ))}
            </ul>
          ) : (
            <div className={cn(card, "px-5 py-14 text-center")}>
              <p className="font-medium text-ink-950">
                {filters.q
                  ? `Nothing matches “${filters.q}”${filters.status === "ALL" ? "" : ` under ${TAB_LABELS[filters.status]}`}.`
                  : filters.page > 1
                    ? "There is nothing on this page."
                    : `Nothing under ${TAB_LABELS[filters.status]} right now.`}
              </p>
              <p className="mt-1 text-sm text-ink-500">
                {filters.q ? "Try part of the reference, or the loading or unloading city." : "They show here as soon as there are."}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {isNarrowed(filters) ? (
                  <IntentLink href={href(DEFAULT_PORTAL_FILTERS)} className={secondaryButton}>
                    Show all requests
                  </IntentLink>
                ) : null}
                <NewRequestLink />
              </div>
            </div>
          )}

          <Pagination filters={filters} total={total} pageCount={pageCount} shown={rows.length} />
        </>
      )}
    </div>
  );
}
