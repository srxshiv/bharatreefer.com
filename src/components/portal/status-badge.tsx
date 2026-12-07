import { STAGE_LABELS, type Stage } from "@/features/portal/status";
import { cn } from "@/lib/cn";

// The same families as the overview's status chart: saffron while a request waits on us, blue
// in review, green once booked, solid navy while it moves.
const STYLES: Record<Stage, string> = {
  received: "bg-saffron-50 text-saffron-600",
  review: "bg-ice-100 text-ice-700",
  booked: "bg-success-soft text-success",
  truck: "bg-success-soft text-success",
  road: "bg-navy-900 text-white",
  part: "bg-navy-900 text-white",
  delivered: "border border-frost-300 text-ink-700",
  closed: "bg-frost-100 text-ink-500",
};

/** Where a request stands, in the client's words: "Received", "Truck allotted", "On the road"… */
export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-semibold whitespace-nowrap",
        STYLES[stage],
        className,
      )}
    >
      {/* A load that is moving right now gets a small beating dot. */}
      {stage === "road" ? <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-white" /> : null}
      {STAGE_LABELS[stage]}
    </span>
  );
}

/** Marks a dedicated booking: whole trucks, with no weight and no quote. */
export function DedicatedBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-md border border-ice-300 px-2 text-xs font-semibold whitespace-nowrap text-ice-700",
        className,
      )}
    >
      Dedicated
    </span>
  );
}
