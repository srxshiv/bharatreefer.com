"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { LoaderCircle, Plus } from "lucide-react";
import {
  addClientAddress,
  makeClientAddressPrimary,
  removeClientAddress,
  resendClientLink,
  type ClientFormState,
} from "@/features/clients/actions";
import type { ClientAddress } from "@/features/clients/data";
import { MAX_CLIENT_EMAILS } from "@/features/clients/schema";
import { cn } from "@/lib/cn";
import { FormMessage } from "../form-parts";
import { input, secondaryButton } from "../ui";

const smallButtonShape =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors disabled:cursor-progress disabled:opacity-60";

const smallButton = cn(smallButtonShape, "border-frost-300 bg-surface text-ink-900 hover:border-ink-400");

/** The same size without the outline, for the action that takes something away. */
const quietButton = cn(smallButtonShape, "border-transparent text-ink-500 hover:border-danger/30 hover:text-danger");

/**
 * A client's email addresses: make one the primary, email one its portal link, remove one
 * (asking first), or add another. One change runs at a time, and its result shows underneath.
 * `canEmail` is false for a switched-off client, which is sent no links.
 */
export function ClientAddresses({
  clientId,
  addresses,
  canEmail,
}: {
  clientId: string;
  addresses: ClientAddress[];
  canEmail: boolean;
}) {
  const id = useId();
  const [state, setState] = useState<ClientFormState>({});
  const [pending, startTransition] = useTransition();
  /** Which button is working, to put the spinner on it. */
  const [busy, setBusy] = useState<string | null>(null);
  /** The address whose removal is waiting for a second click. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");

  function run(key: string, work: () => Promise<ClientFormState>, onSuccess?: () => void) {
    if (pending) return;
    setBusy(key);
    setConfirming(null);
    startTransition(async () => {
      try {
        const result = await work();
        setState(result);
        if (result.success) onSuccess?.();
      } catch {
        setState({ error: "Could not save. Check your connection and try again." });
      } finally {
        setBusy(null);
      }
    });
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    run("add", () => addClientAddress(clientId, formData), () => setNewEmail(""));
  }

  const spinner = <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />;

  return (
    <div>
      <ul className="divide-y divide-frost-200 border-y border-frost-200">
        {addresses.map((address) => (
          <li key={address.id} className="py-3">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 font-medium break-all text-ink-950">{address.email}</span>
              {address.isPrimary ? (
                <span className="inline-flex h-5 items-center rounded bg-navy-900 px-1.5 text-[0.6875rem] font-semibold text-white">
                  Primary
                </span>
              ) : null}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {confirming === address.id ? (
                <>
                  <span className="text-sm text-ink-700">Remove it and sign it out?</span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(`remove-${address.id}`, () => removeClientAddress(clientId, address.id))}
                    className="inline-flex h-9 items-center rounded-lg bg-danger px-3 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
                  >
                    Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(null)}
                    className="inline-flex h-9 items-center rounded-lg px-2 text-sm font-semibold text-ink-500 hover:text-ink-950"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  {address.isPrimary ? null : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(`primary-${address.id}`, () => makeClientAddressPrimary(clientId, address.id))}
                      className={smallButton}
                    >
                      {busy === `primary-${address.id}` ? spinner : null}
                      Make primary
                      <span className="sr-only">: {address.email}</span>
                    </button>
                  )}
                  {canEmail ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(`link-${address.id}`, () => resendClientLink(clientId, address.id))}
                      className={smallButton}
                    >
                      {busy === `link-${address.id}` ? spinner : null}
                      Send link
                      <span className="sr-only"> to {address.email}</span>
                    </button>
                  ) : null}
                  {addresses.length > 1 ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setConfirming(address.id)}
                      className={quietButton}
                    >
                      {busy === `remove-${address.id}` ? spinner : null}
                      Remove
                      <span className="sr-only"> {address.email}</span>
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {addresses.length < MAX_CLIENT_EMAILS ? (
        <form onSubmit={add} className="mt-4">
          <label htmlFor={`${id}-email`} className="block text-sm font-medium text-ink-900">
            Add an address
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id={`${id}-email`}
              name="email"
              type="email"
              inputMode="email"
              required
              maxLength={254}
              autoComplete="off"
              spellCheck={false}
              placeholder="name@company.com"
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              className={cn(input, "min-w-0 flex-1")}
            />
            <button type="submit" disabled={pending} className={cn(secondaryButton, "shrink-0")}>
              {busy === "add" ? spinner : <Plus aria-hidden="true" className="size-4" />}
              Add
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-4 text-sm text-ink-500">
          This client has {MAX_CLIENT_EMAILS} addresses, the most one can have. Remove one to add another.
        </p>
      )}

      <div className="mt-3 empty:hidden">
        <FormMessage state={state} />
      </div>
    </div>
  );
}
