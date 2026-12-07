"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Plus, X } from "lucide-react";
import { createClientAccount, type NewClientState } from "@/features/clients/actions";
import { describeLinkLifetime } from "@/features/clients/link-rules";
import { CLIENT_NOTES_MAX, MAX_CLIENT_EMAILS } from "@/features/clients/schema";
import { cn } from "@/lib/cn";
import { FormMessage, PendingButton } from "../form-parts";
import { SheetSection } from "../sheet";
import { input, primaryButton, secondaryButton } from "../ui";
import { ClientDetailFields } from "./client-detail-fields";

type EmailRow = { key: number; value: string };

const sectionTitle = "font-sans text-base font-semibold text-ink-950";

/**
 * The "New client" panel's form. Submits by hand rather than through `action`, so the fields
 * keep what was typed when something needs correcting. Once the client exists it shows what
 * was emailed and where to go next: `onAnother` starts a fresh form, and `onLeave` closes the
 * panel when a link out of it is followed, so it is not still open on the way back.
 */
export function NewClientForm({ onAnother, onLeave }: { onAnother: () => void; onLeave: () => void }) {
  const id = useId();
  const nextKey = useRef(1);
  const [emails, setEmails] = useState<EmailRow[]>([{ key: 0, value: "" }]);
  const [state, setState] = useState<NewClientState | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = state?.status === "error" ? (state.fieldErrors ?? {}) : {};
  const doneMessage = useRef<HTMLParagraphElement>(null);
  const done = state?.status === "success";

  // The form is replaced by the result, taking the focused button with it. Moving focus to the
  // result keeps keyboard and screen reader users inside the panel, at what just happened.
  useEffect(() => {
    if (done) doneMessage.current?.focus();
  }, [done]);

  function setEmail(key: number, value: string) {
    setEmails((rows) => rows.map((row) => (row.key === key ? { ...row, value } : row)));
  }

  function addEmail() {
    const key = nextKey.current;
    nextKey.current += 1;
    setEmails((rows) => (rows.length >= MAX_CLIENT_EMAILS ? rows : [...rows, { key, value: "" }]));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      try {
        setState(await createClientAccount(formData));
      } catch {
        setState({ status: "error", message: "Could not save. Check your connection and try again." });
      }
    });
  }

  if (state?.status === "success") {
    return (
      <div className="space-y-5">
        <div role="status" className="rounded-xl border border-success/25 bg-success-soft p-4">
          <p ref={doneMessage} tabIndex={-1} className="flex items-start gap-2 font-semibold text-success outline-none">
            <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            <span className="min-w-0 break-words">{state.companyName} is set up</span>
          </p>
          <p className="mt-2 text-sm leading-6 text-ink-700">
            The account has one password. Whoever opens their link first chooses it; after that everyone
            signs in at the client portal with that password and their own address.
          </p>
        </div>

        <p
          role={state.links.delivered ? undefined : "alert"}
          className={cn(
            "flex items-start gap-2 text-sm leading-6 break-words",
            state.links.delivered ? "text-ink-700" : "text-danger",
          )}
        >
          {state.links.delivered ? null : <CircleAlert aria-hidden="true" className="mt-1 size-4 shrink-0" />}
          <span className="min-w-0">
            {state.links.text}
            {state.links.delivered ? "" : " You can send the link again from the client's page."}
          </span>
        </p>

        {state.linked > 0 ? (
          <p className="text-sm leading-6 text-ink-700">
            {state.linked} earlier {state.linked === 1 ? "request" : "requests"} from{" "}
            {state.linked === 1 ? "this client's address is" : "this client's addresses are"} now filed under them.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-frost-200 pt-5">
          <Link href={`/desk/clients/${state.id}`} onClick={onLeave} className={primaryButton}>
            Open client
          </Link>
          <Link href={`/desk/new?client=${state.id}`} onClick={onLeave} className={secondaryButton}>
            New request for them
          </Link>
          <button type="button" onClick={onAnother} className={secondaryButton}>
            Add another client
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-8">
      <SheetSection title="Company">
        <ClientDetailFields id={id} errors={errors} autoFocus />
      </SheetSection>

      <SheetSection
        title="Email addresses"
        description="Each address can sign in to the portal, and every email about their requests goes to all of them. The first is the primary one."
      >
        <ul className="space-y-2">
          {emails.map((row, index) => (
            <li key={row.key} className="flex items-center gap-2">
              <label htmlFor={`${id}-email-${row.key}`} className="sr-only">
                {index === 0 ? "Primary email address" : `Email address ${index + 1}`}
              </label>
              <input
                id={`${id}-email-${row.key}`}
                name="emails"
                type="email"
                inputMode="email"
                maxLength={254}
                autoComplete="off"
                spellCheck={false}
                placeholder={index === 0 ? "accounts@company.com" : "another@company.com"}
                value={row.value}
                onChange={(event) => setEmail(row.key, event.target.value)}
                aria-invalid={errors.emails ? true : undefined}
                aria-describedby={errors.emails ? `${id}-emails-error` : undefined}
                className={cn(input, "min-w-0 flex-1 aria-invalid:border-danger")}
              />
              {index === 0 ? (
                <span className="caption w-10 shrink-0 text-center text-ink-500">Primary</span>
              ) : (
                <button
                  type="button"
                  onClick={() => setEmails((rows) => rows.filter((other) => other.key !== row.key))}
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-frost-100 hover:text-ink-950"
                >
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Remove address {index + 1}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
        {errors.emails ? (
          <p id={`${id}-emails-error`} className="mt-2 text-xs font-medium break-words text-danger">
            {errors.emails}
          </p>
        ) : null}
        {emails.length < MAX_CLIENT_EMAILS ? (
          <button
            type="button"
            onClick={addEmail}
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-frost-300 bg-surface px-3 text-sm font-medium text-ink-900 transition-colors hover:border-ink-400"
          >
            <Plus aria-hidden="true" className="size-4" />
            Add another address
          </button>
        ) : (
          <p className="mt-3 text-xs text-ink-500">A client can have up to {MAX_CLIENT_EMAILS} addresses.</p>
        )}
      </SheetSection>

      <section>
        <label htmlFor={`${id}-notes`} className={cn(sectionTitle, "block")}>
          Internal notes
        </label>
        <p className="mt-1 mb-3 text-sm text-ink-500">Only the team sees these. Never shown in the portal.</p>
        <textarea
          id={`${id}-notes`}
          name="notes"
          rows={3}
          maxLength={CLIENT_NOTES_MAX}
          aria-invalid={errors.notes ? true : undefined}
          aria-describedby={errors.notes ? `${id}-notes-error` : undefined}
          className={cn(input, "h-auto py-2.5 aria-invalid:border-danger")}
        />
        {errors.notes ? (
          <p id={`${id}-notes-error`} className="mt-1.5 text-xs font-medium text-danger">
            {errors.notes}
          </p>
        ) : null}
      </section>

      <div className="border-t border-frost-200 pt-5">
        <p className="text-sm text-ink-500">
          Creating the client emails every address a link to choose the portal password. It works for{" "}
          {describeLinkLifetime("INVITE")}.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <PendingButton pending={pending} pendingLabel="Creating">
            Create client and email the link
          </PendingButton>
          {state?.status === "error" ? <FormMessage state={{ error: state.message }} /> : null}
        </div>
      </div>
    </form>
  );
}
