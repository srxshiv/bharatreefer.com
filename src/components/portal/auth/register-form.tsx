"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { CLIENT_LOGIN_PATH } from "@/features/clients/cookie";
import { registerClient, type RegisterState } from "@/features/clients/portal-actions";
import { REGISTER_FIELDS, fieldErrorsOf, registerClientSchema, type RegisterField } from "@/features/clients/schema";
import { cn } from "@/lib/cn";
import { AuthAlert, AuthSubmit, authField, authLabel } from "./fields";

const FIELDS: Record<
  RegisterField,
  { label: string; type: string; autoComplete: string; inputMode?: "email" | "tel"; placeholder?: string; maxLength: number }
> = {
  companyName: { label: "Company name", type: "text", autoComplete: "organization", maxLength: 120 },
  contactName: { label: "Your name", type: "text", autoComplete: "name", maxLength: 80 },
  phone: {
    label: "Mobile number",
    type: "tel",
    autoComplete: "tel",
    inputMode: "tel",
    placeholder: "98710 94268",
    maxLength: 20,
  },
  email: {
    label: "Work email",
    type: "email",
    autoComplete: "email",
    inputMode: "email",
    placeholder: "you@company.com",
    maxLength: 254,
  },
};

/**
 * Registers a business for the portal. Submits by hand rather than through `action`, so the
 * fields keep what was typed when something needs correcting. `helpPhone` is the business's
 * number as shown, for when the email does not arrive.
 */
export function ClientRegisterForm({ helpPhone }: { helpPhone: string }) {
  const id = useId();
  const [state, setState] = useState<RegisterState>({ status: "idle" });
  const [pending, startTransition] = useTransition();
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const doneHeading = useRef<HTMLHeadingElement>(null);
  const done = state.status === "success";

  // The form is replaced by the confirmation, taking the focused button with it. Moving focus
  // to the confirmation keeps keyboard and screen reader users where the page now is.
  useEffect(() => {
    if (done) doneHeading.current?.focus();
  }, [done]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    // The same rules the server applies, checked first so a slip is pointed out at once.
    const parsed = registerClientSchema.safeParse(
      Object.fromEntries(REGISTER_FIELDS.map((name) => [name, String(formData.get(name) ?? "")])),
    );
    if (!parsed.success) {
      const fieldErrors = fieldErrorsOf<RegisterField>(parsed.error);
      setState({ status: "error", message: "Please check the highlighted fields.", fieldErrors });
      const first = REGISTER_FIELDS.find((name) => fieldErrors[name]);
      if (first) form.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }

    startTransition(async () => {
      try {
        setState(await registerClient(formData));
      } catch {
        setState({ status: "error", message: "We could not reach the server. Check your connection and try again." });
      }
    });
  }

  if (state.status === "success") {
    return (
      <div role="status" className="rounded-2xl border border-frost-200 bg-frost-50 p-6">
        <span className="grid size-11 place-items-center rounded-xl bg-success-soft text-success">
          <MailCheck aria-hidden="true" className="size-5" />
        </span>
        <h2 ref={doneHeading} tabIndex={-1} className="mt-4 text-lg font-semibold text-ink-950 outline-none">
          Check your inbox
        </h2>
        <p className="mt-2 text-[15px] leading-6 text-ink-600">
          We have sent an email to <span className="font-medium break-all text-ink-950">{state.email}</span>. Open
          the link in it to choose your password and get into your portal. If this address already has an
          account, the email takes you to that one.
        </p>
        <p className="mt-3 text-sm leading-6 text-ink-500">
          Nothing after a few minutes? Look in your spam folder, or call us on {helpPhone}.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <Link href={CLIENT_LOGIN_PATH} className="font-semibold text-ice-700 underline underline-offset-4">
            Back to sign in
          </Link>
          <button
            type="button"
            onClick={() => setState({ status: "idle" })}
            className="font-medium text-ink-500 underline underline-offset-4 hover:text-ink-950"
          >
            Use another address
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {state.status === "error" && state.message ? <AuthAlert tone="error">{state.message}</AuthAlert> : null}

      {REGISTER_FIELDS.map((name, index) => {
        const { label, ...input } = FIELDS[name];
        const error = errors[name];
        return (
          <div key={name}>
            <label htmlFor={`${id}-${name}`} className={authLabel}>
              {label}
            </label>
            <input
              {...input}
              id={`${id}-${name}`}
              name={name}
              required
              autoFocus={index === 0}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-${name}-error` : undefined}
              className={cn(authField, "mt-2")}
            />
            {error ? (
              <p id={`${id}-${name}-error`} className="mt-1.5 text-xs font-medium text-danger">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}

      {/* Bots fill this in; people never see it. */}
      <div aria-hidden="true" className="absolute left-[-200vw] size-px overflow-hidden">
        <label>
          Reference
          <input type="text" name="portal_ref" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <p className="text-sm leading-6 text-ink-500">
        We email you a link to choose your password. Nothing else is needed to start.
      </p>

      <AuthSubmit pending={pending} pendingLabel="Setting up">
        Create my account
      </AuthSubmit>
    </form>
  );
}
