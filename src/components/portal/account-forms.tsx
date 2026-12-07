"use client";

import { useActionState, useId, useState } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { FormMessage, SubmitButton } from "@/components/admin/form-parts";
import { input, label } from "@/components/admin/ui";
import { changeClientPassword, updateClientProfile, type ClientAuthState } from "@/features/clients/portal-actions";
import { cn } from "@/lib/cn";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/password-policy";

/**
 * The two details a client keeps up to date themselves: who we should ask for, and the mobile
 * we call. Our desk and the request form start from these.
 */
export function ContactForm({ contactName, phone }: { contactName: string; phone: string }) {
  const id = useId();
  return (
    <ActionForm action={updateClientProfile} submitLabel="Save contact">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-name`} className={label}>
            Contact person
          </label>
          <input
            id={`${id}-name`}
            name="contactName"
            type="text"
            autoComplete="name"
            defaultValue={contactName}
            required
            maxLength={80}
            className={cn(input, "mt-2")}
          />
        </div>
        <div>
          <label htmlFor={`${id}-phone`} className={label}>
            Mobile number
          </label>
          <input
            id={`${id}-phone`}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            defaultValue={phone}
            required
            maxLength={20}
            className={cn(input, "mt-2 font-mono")}
          />
        </div>
      </div>
    </ActionForm>
  );
}

const INITIAL: ClientAuthState = {};

const PASSWORD_FIELDS = [
  { name: "currentPassword", label: "Current password", autoComplete: "current-password" },
  { name: "newPassword", label: "New password", autoComplete: "new-password" },
  { name: "confirmPassword", label: "Repeat new password", autoComplete: "new-password" },
] as const;

/**
 * Changes the account's one password. Sent through the form's `action`, so the boxes empty
 * themselves once it is done and a password never lingers on screen.
 */
export function ChangePasswordForm() {
  const id = useId();
  const [state, action] = useActionState(changeClientPassword, INITIAL);
  const [shown, setShown] = useState(false);

  return (
    <form action={action} className="max-w-sm space-y-4">
      {PASSWORD_FIELDS.map((field) => (
        <div key={field.name}>
          <label htmlFor={`${id}-${field.name}`} className={label}>
            {field.label}
          </label>
          <input
            id={`${id}-${field.name}`}
            name={field.name}
            type={shown ? "text" : "password"}
            autoComplete={field.autoComplete}
            required
            minLength={field.name === "currentPassword" ? undefined : PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            className={cn(input, "mt-2")}
          />
        </div>
      ))}
      <label className="flex w-fit items-center gap-2 text-sm text-ink-700">
        <input
          type="checkbox"
          checked={shown}
          onChange={(event) => setShown(event.target.checked)}
          className="size-4 rounded border-frost-300"
        />
        Show what I type
      </label>
      <p className="text-sm text-ink-500">Use at least {PASSWORD_MIN_LENGTH} characters.</p>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving">Change password</SubmitButton>
    </form>
  );
}
