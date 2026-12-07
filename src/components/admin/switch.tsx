"use client";

import { cn } from "@/lib/cn";

/**
 * An on/off switch. Pass `name` to submit "on" with a form when it is on.
 *
 * Its name for screen readers is `label`, or the visible text `labelledBy` points at.
 * `disabled` greys it out and stops it changing, but leaves it reachable by keyboard, so the
 * hint that says why (`describedBy`) is still read out.
 */
export function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  describedBy,
  disabled = false,
  name,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Read by screen readers; the visible label sits next to the switch. */
  label?: string;
  /** The id of the visible label, in place of `label`. */
  labelledBy?: string;
  /** The id of a hint under the label. */
  describedBy?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
}) {
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className={cn(
          "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200",
          checked ? "bg-success" : "bg-frost-300",
          disabled && "cursor-not-allowed opacity-50",
          className,
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-5.5 rounded-full bg-white shadow-sm transition-transform duration-200",
            checked ? "translate-x-[1.375rem]" : "translate-x-[0.1875rem]",
          )}
        />
      </button>
      {name && checked ? <input type="hidden" name={name} value="on" /> : null}
    </>
  );
}
