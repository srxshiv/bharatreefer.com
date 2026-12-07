"use client";

import { useActionState, useId, useState, type FormEvent } from "react";
import { setClientPassword, type ClientAuthState } from "@/features/clients/portal-actions";
import { newPasswordProblem } from "@/features/clients/schema";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/password-policy";
import { AuthAlert, AuthSubmit, PasswordField } from "./fields";

const INITIAL: ClientAuthState = {};

/**
 * Chooses the account's password from an emailed link. `email` is the address the link was
 * sent to, which is the one that gets signed in. `firstTime` words it for a new account.
 */
export function ClientSetPasswordForm({
  token,
  email,
  firstTime,
}: {
  token: string;
  email: string;
  firstTime: boolean;
}) {
  const [state, action, pending] = useActionState(setClientPassword, INITIAL);
  // What the browser found wrong before sending. Sending clears the boxes (a form is reset once
  // its action has run), so a slip like two passwords that differ is caught here instead.
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const errorId = `${id}-error`;
  const error = problem ?? state.error;

  function check(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const found = newPasswordProblem(String(data.get("newPassword") ?? ""), String(data.get("confirmPassword") ?? ""));
    setProblem(found);
    // Stops the form's action from running.
    if (found) event.preventDefault();
  }

  return (
    <form action={action} onSubmit={check} noValidate className="space-y-5">
      <input type="hidden" name="token" value={token} />
      {/* Tells password managers which account the new password belongs to. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />

      {error ? (
        <AuthAlert id={errorId} tone="error">
          {error}
        </AuthAlert>
      ) : null}

      <PasswordField
        id={`${id}-new`}
        label={firstTime ? "Password" : "New password"}
        name="newPassword"
        autoComplete="new-password"
        autoFocus
        required
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        aria-invalid={Boolean(error) || undefined}
        describedBy={error ? `${errorId} ${id}-hint` : `${id}-hint`}
      />
      <PasswordField
        id={`${id}-confirm`}
        label={firstTime ? "Repeat password" : "Repeat new password"}
        name="confirmPassword"
        autoComplete="new-password"
        required
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        aria-invalid={Boolean(error) || undefined}
        describedBy={error ? errorId : undefined}
      />

      <p id={`${id}-hint`} className="text-sm leading-6 text-ink-500">
        Use at least {PASSWORD_MIN_LENGTH} characters. One password serves every email address on your
        company&apos;s account{firstTime ? "." : "; saving it signs the account out on every other device."}
      </p>

      <AuthSubmit pending={pending} pendingLabel="Saving">
        {firstTime ? "Save and open my portal" : "Save and sign in"}
      </AuthSubmit>
    </form>
  );
}
