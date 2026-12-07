"use client";

import { useDeferredValue, useId, useState } from "react";
import { ChevronRight, Plus, Search, UserRoundPlus, X } from "lucide-react";
import type { ClientListItem } from "@/features/clients/data";
import { matchesClientSearch } from "@/features/clients/search";
import { CLIENT_STATUSES, CLIENT_STATUS_SHORT_LABELS, type ClientStatus } from "@/features/clients/status";
import { cn } from "@/lib/cn";
import { formatShortDateTimeInIndia } from "@/lib/dates";
import { formatIndianMobile } from "@/lib/phone";
import { IntentLink } from "../intent-link";
import { Sheet } from "../sheet";
import { card, input, primaryButton, secondaryButton } from "../ui";
import { ClientStatusBadge } from "./client-status-badge";
import { NewClientForm } from "./new-client-form";

/** Rows shown at first, and added by each "Show more". Keeps a long list quick to type in. */
const PAGE = 60;

/** Column widths shared by the header row and every row on wide screens. */
const COLUMNS = "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.4fr)_5rem_8.5rem_11.5rem_1rem] lg:gap-x-4";

type Filter = ClientStatus | "ALL";

/**
 * Every client, searchable and filtered by where its portal account stands, with the "New
 * client" panel. Each row opens the client's own page.
 */
export function ClientList({ clients }: { clients: ClientListItem[] }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  // Counts how many forms the panel has shown, so "Add another client" starts an empty one.
  const [formKey, setFormKey] = useState(0);
  // Typing stays quick with hundreds of clients: the list catches up a moment later.
  const deferredQuery = useDeferredValue(query);

  const found = clients.filter((client) => matchesClientSearch(client, deferredQuery));
  const counts: Record<Filter, number> = { ALL: found.length, ACTIVE: 0, INVITED: 0, DISABLED: 0 };
  for (const client of found) counts[client.status] += 1;
  const matching = filter === "ALL" ? found : found.filter((client) => client.status === filter);
  const shown = matching.slice(0, limit);

  function openPanel() {
    setFormKey((key) => key + 1);
    setAdding(true);
  }

  function clearSearch() {
    setQuery("");
    setFilter("ALL");
    setLimit(PAGE);
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-64">
          <label htmlFor={searchId} className="sr-only">
            Search clients
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-400"
          />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(PAGE);
            }}
            placeholder="Search company, contact, mobile or email"
            autoComplete="off"
            className={cn(input, "pl-9")}
          />
        </div>
        <button type="button" onClick={openPanel} className={cn(primaryButton, "shrink-0")}>
          <Plus aria-hidden="true" className="size-4" />
          New client
        </button>
      </div>

      {clients.length > 0 ? (
        <div role="group" aria-label="Show clients" className="-mx-5 mt-4 flex gap-1.5 overflow-x-auto px-5 pb-1 sm:mx-0 sm:px-0">
          {(["ALL", ...CLIENT_STATUSES] as const).map((value) => {
            const active = filter === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilter(value);
                  setLimit(PAGE);
                }}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium whitespace-nowrap transition-colors",
                  active
                    ? "border-navy-900 bg-navy-900 text-white"
                    : "border-frost-300 bg-surface text-ink-700 hover:border-ink-400",
                )}
              >
                {value === "ALL" ? "All" : CLIENT_STATUS_SHORT_LABELS[value]}
                <span className={cn("font-mono text-xs", active ? "text-white/75" : "text-ink-500")}>{counts[value]}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className={cn(card, "mt-4 overflow-hidden")}>
        {clients.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-xl bg-frost-100 text-ink-500">
              <UserRoundPlus aria-hidden="true" className="size-6" />
            </span>
            <h2 className="mt-4 font-sans text-base font-semibold text-ink-950">No clients yet</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-ink-500">
              Add the companies you deliver for. Each gets an email with a link to set their portal password,
              and their requests are kept together here.
            </p>
            <button type="button" onClick={openPanel} className={cn(primaryButton, "mt-5")}>
              <Plus aria-hidden="true" className="size-4" />
              New client
            </button>
          </div>
        ) : matching.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-medium text-ink-950">No client matches.</p>
            <p className="mt-1 text-sm text-ink-500">Check the spelling, or look under another tab.</p>
            <button type="button" onClick={clearSearch} className={cn(secondaryButton, "mt-5")}>
              <X aria-hidden="true" className="size-4" />
              Clear search
            </button>
          </div>
        ) : (
          <>
            <div
              aria-hidden="true"
              className={cn("caption hidden border-b border-frost-200 bg-frost-50 px-5 py-2.5 text-ink-500 lg:grid", COLUMNS)}
            >
              <span>Company</span>
              <span>Email addresses</span>
              <span className="text-right">Requests</span>
              <span>Last sign-in</span>
              <span>Portal</span>
              <span />
            </div>
            <ul className="divide-y divide-frost-200">
              {shown.map((client) => (
                <li key={client.id}>
                  <IntentLink
                    href={`/desk/clients/${client.id}`}
                    className={cn(
                      "group grid gap-x-3 gap-y-1.5 px-5 py-3.5 transition-colors hover:bg-frost-50 focus-visible:bg-frost-50 lg:items-center",
                      COLUMNS,
                    )}
                  >
                    <div className={cn("min-w-0", client.status === "DISABLED" && "opacity-60")}>
                      <p className="truncate font-medium text-ink-950">{client.companyName}</p>
                      <p className="truncate text-sm text-ink-500">
                        {client.contactName} · <span className="font-mono">{formatIndianMobile(client.phone)}</span>
                        {client.city ? ` · ${client.city}` : ""}
                      </p>
                    </div>

                    <div className={cn("min-w-0 text-sm", client.status === "DISABLED" && "opacity-60")}>
                      <p className="truncate text-ink-800">{client.emails[0] ?? "No address"}</p>
                      {client.emails.length > 1 ? (
                        <p className="truncate text-ink-500">
                          {client.emails.length === 2 ? client.emails[1] : `and ${client.emails.length - 1} more`}
                        </p>
                      ) : null}
                    </div>

                    {/* One line on phones; three columns of the grid on wide screens. */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 lg:contents">
                      <p className="text-sm text-ink-700 lg:text-right">
                        <span className="font-mono font-semibold text-ink-950">{client.requests}</span>
                        <span className="lg:sr-only"> {client.requests === 1 ? "request" : "requests"}</span>
                      </p>

                      <p className="text-sm text-ink-500">
                        <span className="lg:sr-only">Last sign-in: </span>
                        {client.lastLoginAt ? formatShortDateTimeInIndia(client.lastLoginAt) : "Never"}
                      </p>

                      <div className="flex">
                        <ClientStatusBadge status={client.status} />
                      </div>
                    </div>

                    <ChevronRight
                      aria-hidden="true"
                      className="hidden size-4 text-ink-400 transition-transform group-hover:translate-x-0.5 lg:block"
                    />
                  </IntentLink>
                </li>
              ))}
            </ul>
            {matching.length > shown.length ? (
              <div className="border-t border-frost-200 px-5 py-3 text-center">
                <button type="button" onClick={() => setLimit((value) => value + PAGE)} className={secondaryButton}>
                  Show {Math.min(PAGE, matching.length - shown.length)} more
                </button>
                <p className="mt-2 text-xs text-ink-500">
                  Showing {shown.length} of {matching.length}
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>

      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        eyebrow="Clients"
        title="New client"
        description="A company you deliver for, and its portal account."
      >
        {/* Keyed so every opening, and "Add another client", starts from an empty form. */}
        {adding ? (
          <NewClientForm
            key={formKey}
            onAnother={() => setFormKey((key) => key + 1)}
            onLeave={() => setAdding(false)}
          />
        ) : null}
      </Sheet>
    </>
  );
}
