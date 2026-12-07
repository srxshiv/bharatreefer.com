"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import type { ClientOption } from "@/features/clients/types";
import { saveQuoteClient, type AdminFormState } from "@/features/quotes/admin-actions";
import { CLIENT_FIELD } from "@/features/quotes/schema";
import { cn } from "@/lib/cn";
import { FormMessage } from "../form-parts";
import { input } from "../ui";

/**
 * Admins file a request under a registered client, move it to another, or take it out again:
 * for a request that came in from an address the client had not registered, or was entered
 * without choosing them. The client then sees it in their portal and all their addresses get
 * its emails. A dedicated booking always belongs to a client, so it can only be moved.
 */
export function ClientForm({
  quoteId,
  clientId,
  current,
  options,
  dedicated,
}: {
  quoteId: string;
  /** The client the request is filed under now, if any. */
  clientId: string | null;
  /** That client's name, for when it is no longer in `options` because it was switched off. */
  current: { companyName: string; disabled: boolean } | null;
  /** Every client that can be chosen (none of them switched off). */
  options: ClientOption[];
  dedicated: boolean;
}) {
  const fieldId = useId();
  const [state, setState] = useState<AdminFormState>({});
  const [pending, startTransition] = useTransition();
  // A switched-off client cannot be chosen, but stays listed while the request is theirs.
  const listsCurrent = clientId === null || options.some((option) => option.id === clientId);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        setState(await saveQuoteClient(quoteId, formData));
      } catch {
        setState({ error: "Could not save. Check your connection and try again." });
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <label htmlFor={fieldId} className="sr-only">
        File under client
      </label>
      <div className="flex gap-2">
        {/* Keyed on the saved client, so the picker follows a change made somewhere else. */}
        <select
          key={clientId ?? ""}
          id={fieldId}
          name={CLIENT_FIELD}
          defaultValue={clientId ?? ""}
          className={cn(input, "h-10 min-w-0 flex-1")}
        >
          {/* A dedicated booking is never without a client, so "No client" is not offered for one. */}
          {dedicated ? (
            clientId ? null : (
              <option value="" disabled>
                Choose a client
              </option>
            )
          ) : (
            <option value="">No client</option>
          )}
          {!listsCurrent && clientId && current ? (
            <option value={clientId}>
              {current.companyName}
              {current.disabled ? ", switched off" : ""}
            </option>
          ) : null}
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.companyName} ({option.contactName})
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 shrink-0 items-center rounded-lg border border-frost-300 bg-surface px-3 text-sm font-semibold text-ink-950 transition-colors hover:border-ink-400 disabled:opacity-60"
        >
          {pending ? "Saving" : "Save"}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
