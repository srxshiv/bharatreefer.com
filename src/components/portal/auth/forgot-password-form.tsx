"use client";

import { useActionState, useId } from "react";
import { Mail } from "lucide-react";
import { requestClientPasswordReset, type ClientAuthState } from "@/features/clients/portal-actions";
import { cn } from "@/lib/cn";
import { AuthAlert, AuthSubmit, authField, authLabel } from "./fields";

const INITIAL: ClientAuthState = {};

/** Asks for a link to choose a password. The answer is the same whatever address is entered. */
export function ClientForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestClientPasswordReset, INITIAL);
  const id = useId();
  const messageId = `${id}-message`;

  return (
    <form action={action} className="space-y-5">
      {state.error ? (
        <AuthAlert id={messageId} tone="error">
          {state.error}
        </AuthAlert>
      ) : state.success ? (
        <AuthAlert id={messageId} tone="success">
          {state.success}
        </AuthAlert>
      ) : null}

      <div>
        <label htmlFor={`${id}-email`} className={authLabel}>
          Email
        </label>
        <div className="relative mt-2">
          <Mail
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-ink-400"
          />
          <input
            id={`${id}-email`}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoFocus
            placeholder="you@company.com"
            defaultValue={state.email}
            required
            maxLength={254}
            aria-invalid={Boolean(state.error) || undefined}
            aria-describedby={state.error || state.success ? messageId : undefined}
            className={cn(authField, "pl-11")}
          />
        </div>
      </div>

      <AuthSubmit pending={pending} pendingLabel="Sending">
        {state.success ? "Send it again" : "Email me a link"}
      </AuthSubmit>
    </form>
  );
}
