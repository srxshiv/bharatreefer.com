"use client";

import { useActionState, useId } from "react";
import { Mail } from "lucide-react";
import { clientLogin, type ClientAuthState } from "@/features/clients/portal-actions";
import { cn } from "@/lib/cn";
import { AuthAlert, AuthSubmit, PasswordField, authField, authLabel } from "./fields";

const INITIAL: ClientAuthState = {};

/**
 * The portal's sign-in form. Sent through the form's `action`, like the desk's, so it works
 * before the page's scripts have loaded and a password never ends up in the address bar.
 */
export function ClientLoginForm({ className }: { className?: string }) {
  const [state, action, pending] = useActionState(clientLogin, INITIAL);
  const id = useId();
  const failed = Boolean(state.error);
  const errorId = `${id}-error`;

  return (
    <form action={action} className={cn("space-y-5", className)}>
      {failed ? (
        <AuthAlert id={errorId} tone="error">
          {state.error}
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
            // A sign-in page has one job; starting in the email field saves a click.
            autoFocus
            placeholder="you@company.com"
            defaultValue={state.email}
            required
            maxLength={254}
            aria-invalid={failed || undefined}
            aria-describedby={failed ? errorId : undefined}
            className={cn(authField, "pl-11")}
          />
        </div>
      </div>

      <PasswordField
        id={`${id}-password`}
        label="Password"
        name="password"
        autoComplete="current-password"
        required
        aria-invalid={failed || undefined}
        describedBy={failed ? errorId : undefined}
      />

      <AuthSubmit pending={pending} pendingLabel="Signing in">
        Sign in
      </AuthSubmit>
    </form>
  );
}
