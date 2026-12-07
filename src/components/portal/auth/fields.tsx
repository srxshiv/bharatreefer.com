"use client";

import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { ArrowRight, CircleAlert, CircleCheck, Eye, EyeOff, LoaderCircle, Lock } from "lucide-react";
import { cn } from "@/lib/cn";

// The parts the portal's signed-out forms share, in the sign-in page's larger, rounder style.

export const authField = cn(
  "h-12 w-full rounded-xl border border-frost-300 bg-surface px-4 text-[15px] text-ink-950 shadow-xs",
  "transition-[border-color,box-shadow] placeholder:text-ink-400 hover:border-frost-400",
  "focus:border-ice-500 focus:ring-4 focus:ring-ice-500/15 focus:outline-none",
  "aria-invalid:border-danger/60",
);

export const authLabel = "block text-sm font-medium text-ink-900";

/** The result of the last submission, in a box above the fields. Errors are announced at once. */
export function AuthAlert({ id, tone, children }: { id?: string; tone: "error" | "success"; children: ReactNode }) {
  const Icon = tone === "error" ? CircleAlert : CircleCheck;
  return (
    <div
      id={id}
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm",
        tone === "error" ? "border-danger/15 bg-danger-soft text-danger" : "border-success/20 bg-success-soft text-success",
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <p className="min-w-0 break-words">{children}</p>
    </div>
  );
}

/** The form's one button. While `pending` it is disabled and says what is happening. */
export function AuthSubmit({
  pending,
  pendingLabel,
  children,
}: {
  pending: boolean;
  pendingLabel: string;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(
        "group inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 text-[15px] font-medium text-white",
        "shadow-[0_12px_24px_-12px_rgb(1_39_84/0.7)] transition-colors hover:bg-navy-800 disabled:cursor-progress disabled:opacity-75",
      )}
    >
      {pending ? (
        <>
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          {pendingLabel}
        </>
      ) : (
        <>
          {children}
          <ArrowRight aria-hidden="true" className="size-4 transition-transform group-hover:translate-x-0.5" />
        </>
      )}
    </button>
  );
}

/**
 * A password box with a button to show what was typed and a warning while Caps Lock is on.
 * `id` must be unique on the page (pass one made with `useId`).
 */
export function PasswordField({
  id,
  label,
  describedBy,
  className,
  ...input
}: {
  id: string;
  label: string;
  /** Ids of other elements that describe the field, such as the form's error. */
  describedBy?: string;
} & Omit<ComponentProps<"input">, "id" | "type" | "aria-describedby">) {
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  function trackCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    setCapsLock(event.getModifierState("CapsLock"));
  }

  return (
    <div className={className}>
      <label htmlFor={id} className={authLabel}>
        {label}
      </label>
      <div className="relative mt-2">
        <Lock
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-ink-400"
        />
        <input
          {...input}
          id={id}
          type={shown ? "text" : "password"}
          onKeyDown={trackCapsLock}
          onKeyUp={trackCapsLock}
          onBlur={() => setCapsLock(false)}
          aria-describedby={cn(describedBy, capsLock && `${id}-capslock`) || undefined}
          className={cn(authField, "pr-12 pl-11")}
        />
        <button
          type="button"
          onClick={() => setShown((value) => !value)}
          aria-pressed={shown}
          aria-controls={id}
          className="absolute inset-y-0 right-1.5 my-auto grid size-9 place-items-center rounded-lg text-ink-400 transition-colors hover:bg-frost-100 hover:text-ink-950"
        >
          {shown ? <EyeOff aria-hidden="true" className="size-4.5" /> : <Eye aria-hidden="true" className="size-4.5" />}
          <span className="sr-only">{shown ? "Hide password" : "Show password"}</span>
        </button>
      </div>
      {capsLock ? (
        <p id={`${id}-capslock`} className="mt-2 text-xs font-medium text-saffron-600">
          Caps Lock is on.
        </p>
      ) : null}
    </div>
  );
}
