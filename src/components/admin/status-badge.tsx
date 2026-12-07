import { STATUS_LABELS, type QuoteStatusId } from "@/features/quotes/status";
import { cn } from "@/lib/cn";

const STYLES: Record<QuoteStatusId, string> = {
  NEW: "bg-navy-900 text-white",
  CONTACTED: "bg-frost-200 text-ink-900",
  QUOTED: "bg-success-soft text-success",
  COMPLETED: "border border-frost-300 text-ink-600",
  LOST: "bg-frost-100 text-ink-600",
  SPAM: "bg-danger-soft text-danger",
};

export function StatusBadge({ status }: { status: QuoteStatusId }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap",
        STYLES[status],
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

/**
 * Marks a dedicated booking wherever requests are listed: whole trucks for a registered client,
 * booked without a weight or a price. Small by default, to sit inside a row or a card; `size`
 * "md" matches the status badge it stands beside on a request.
 */
export function DedicatedBadge({ size = "sm", className }: { size?: "sm" | "md"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md bg-ice-50 font-semibold whitespace-nowrap text-ice-700",
        size === "md" ? "h-6 px-2 text-xs" : "h-5 px-1.5 text-[0.6875rem]",
        className,
      )}
    >
      Dedicated
    </span>
  );
}
