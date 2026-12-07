"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Building2, Check, ChevronDown, Search, X } from "lucide-react";
import { matchesClientSearch } from "@/features/clients/search";
import type { ClientOption } from "@/features/clients/types";
import { CLIENT_FIELD } from "@/features/quotes/schema";
import { cn } from "@/lib/cn";
import { input } from "../ui";

/** The choice that files the request under nobody. Always first in the list. */
export const NO_CLIENT_LABEL = "No client (walk-in or caller)";

/** Most clients listed at once. Typing narrows the rest down. */
const MAX_LISTED = 50;

/** The clients matching what was typed: by company, contact, an email address or digits of the mobile. */
function findClients(options: ClientOption[], query: string): ClientOption[] {
  if (query.trim() === "") return options;
  return options.filter((option) => matchesClientSearch({ ...option, city: null, state: null }, query));
}

/**
 * Which registered client a request is for: a text box that searches the client list as you
 * type, with the matches in a list under it. Arrow keys move through the list, Enter chooses,
 * Escape closes it. The chosen client's id is submitted with the form as `clientId` (empty for
 * no client).
 *
 * Built here rather than with a `<select>` because the list is long and the team knows a
 * client by different things: the company, the person, a phone number, an email address.
 */
export function ClientPicker({
  inputId,
  options,
  value,
  onChange,
  error,
}: {
  /** The id of the text box, for its label and for moving focus to it. */
  inputId: string;
  /** Every client that can be chosen, in the order to list them. */
  options: ClientOption[];
  /** The chosen client's id, or "" for none. */
  value: string;
  onChange: (client: ClientOption | null) => void;
  /** A problem with the choice, shown under the box. */
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The row the keyboard is on: 0 is "No client", 1 and up the clients listed, -1 none.
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const listId = `${inputId}-list`;
  const selected = options.find((option) => option.id === value) ?? null;
  const matches = open ? findClients(options, query) : options;
  const listed = matches.slice(0, MAX_LISTED);
  const activeRow = Math.min(active, listed.length);
  const searching = query.trim() !== "";

  // Keeps the row the keyboard is on in view as the arrow keys move down a long list.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, activeRow]);

  /** Opens the full list, starting on the client already chosen. */
  function openList() {
    const at = selected ? options.slice(0, MAX_LISTED).findIndex((option) => option.id === selected.id) : -1;
    setQuery("");
    setActive(at + 1);
    setOpen(true);
  }

  function closeList() {
    setOpen(false);
    setQuery("");
  }

  function choose(row: number) {
    if (row < 0) return;
    onChange(row === 0 ? null : (listed[row - 1] ?? null));
    closeList();
  }

  function search(typed: string) {
    // Typed onto the end of the chosen name while the list was closed: only the new part is
    // the search, not "Acme Foodsz".
    const shown = selected?.companyName ?? "";
    const text = !open && shown !== "" && typed.startsWith(shown) ? typed.slice(shown.length) : typed;
    setQuery(text);
    setOpen(true);
    // Enter takes the first match. With nothing found it does nothing, rather than quietly
    // choosing "No client"; with nothing typed the list starts at the top.
    setActive(text.trim() === "" ? 0 : findClients(options, text).length > 0 ? 1 : -1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return openList();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(Math.max(0, Math.min(listed.length, activeRow + step)));
    } else if (event.key === "Enter" && open) {
      // Chooses from the list instead of sending the form.
      event.preventDefault();
      choose(activeRow);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeList();
    }
  }

  const row = (index: number) =>
    cn(
      "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left",
      index === activeRow ? "bg-frost-100" : "hover:bg-frost-50",
    );

  return (
    <div>
      {/* The box and its list. The icons and the list are placed against the box alone. */}
      <div className="relative">
        {selected && !open ? (
          <Building2 aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ice-600" />
        ) : (
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-400" />
        )}
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && activeRow >= 0 ? `${listId}-${activeRow}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          autoComplete="off"
          spellCheck={false}
          // While the list is open the box holds what is being searched for, otherwise the choice.
          value={open ? query : (selected?.companyName ?? "")}
          placeholder={open ? "Type a company, person, mobile or email" : NO_CLIENT_LABEL}
          onChange={(event) => search(event.target.value)}
          onClick={() => {
            if (!open) openList();
          }}
          // Reached with the keyboard, the chosen name is selected, so typing starts a new search.
          onFocus={(event) => event.target.select()}
          onBlur={closeList}
          onKeyDown={handleKeyDown}
          className={cn(input, "pr-10 pl-9 placeholder:text-ink-500 aria-invalid:border-danger", selected && !open && "font-medium")}
        />
        {selected && !open ? (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              inputRef.current?.focus();
            }}
            className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-500 transition-colors hover:bg-frost-100 hover:text-ink-950"
          >
            <X aria-hidden="true" className="size-4" />
            <span className="sr-only">Clear the client</span>
          </button>
        ) : (
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-400" />
        )}

        {open ? (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label="Clients"
            // Keeps the focus in the text box when a row is pressed, so the list is still there for the click.
            onMouseDown={(event) => event.preventDefault()}
            className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-frost-200 bg-surface p-1 shadow-xl"
          >
            <li
              id={`${listId}-0`}
              role="option"
              aria-selected={selected === null}
              data-active={activeRow === 0}
              onPointerMove={() => setActive(0)}
              onClick={() => choose(0)}
              className={row(0)}
            >
              <span className="min-w-0 flex-1 text-sm text-ink-700">{NO_CLIENT_LABEL}</span>
              {selected === null ? <Check aria-hidden="true" className="size-4 shrink-0 text-ice-600" /> : null}
            </li>
            {listed.map((option, index) => (
              <li
                key={option.id}
                id={`${listId}-${index + 1}`}
                role="option"
                aria-selected={option.id === selected?.id}
                data-active={activeRow === index + 1}
                onPointerMove={() => setActive(index + 1)}
                onClick={() => choose(index + 1)}
                className={row(index + 1)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink-950">{option.companyName}</span>
                  <span className="block truncate text-xs text-ink-500">
                    {option.contactName}
                    {option.emails[0] ? ` · ${option.emails[0]}` : ""}
                    {option.emails.length > 1 ? ` + ${option.emails.length - 1} more` : ""}
                  </span>
                </span>
                {option.id === selected?.id ? <Check aria-hidden="true" className="size-4 shrink-0 text-ice-600" /> : null}
              </li>
            ))}
            {matches.length === 0 ? (
              <li role="presentation" className="px-3 py-2 text-sm text-ink-500">
                {options.length === 0 ? "No clients are registered yet." : `No client matches “${query.trim()}”.`}
              </li>
            ) : null}
            {matches.length > listed.length ? (
              <li role="presentation" className="px-3 py-2 text-xs text-ink-500">
                {matches.length - listed.length} more. Type to narrow the list.
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      {/* Read by the server action as "clientId". */}
      <input type="hidden" name={CLIENT_FIELD} value={selected?.id ?? ""} />

      {/* Tells a screen reader how the list changed as it was typed in. */}
      <p role="status" className="sr-only">
        {open && searching ? (matches.length === 0 ? "No client matches." : `${matches.length} ${matches.length === 1 ? "client matches" : "clients match"}.`) : ""}
      </p>

      {error ? (
        <p id={`${inputId}-error`} role="alert" className="mt-1.5 text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
