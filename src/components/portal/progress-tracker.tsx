import { Check, CircleX, ClipboardCheck, Inbox, Navigation, PackageCheck, Truck, type LucideIcon } from "lucide-react";
import { STAGE_LABELS } from "@/features/portal/status";
import type { Tracker, TrackerStep, TrackerStepId } from "@/features/portal/tracker";
import { cn } from "@/lib/cn";
import { formatShortDateTimeInIndia } from "@/lib/dates";

const ICONS: Record<TrackerStepId, LucideIcon> = {
  received: Inbox,
  booked: ClipboardCheck,
  truck: Truck,
  road: Navigation,
  delivered: PackageCheck,
};

const STATE_WORDS: Record<TrackerStep["state"], string> = {
  done: "done",
  current: "where your load is now",
  upcoming: "still to come",
};

/** Whether the step is where the load is: the current one, or the last one of a finished journey. */
function isHere(tracker: Tracker, index: number): boolean {
  return tracker.steps[index].state === "current" || (tracker.complete && index === tracker.steps.length - 1);
}

/** A request that was closed: said plainly, in place of steps it will not take. */
function Closed({ tracker, compact }: { tracker: Tracker; compact: boolean }) {
  const received = tracker.steps[0].at;
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border border-frost-200 bg-frost-50", compact ? "px-3.5 py-3" : "px-5 py-4")}>
      <CircleX aria-hidden="true" className={cn("mt-0.5 shrink-0 text-ink-400", compact ? "size-4.5" : "size-5")} />
      <div className="min-w-0">
        <p className={cn("font-semibold text-ink-950", compact ? "text-sm" : "text-base")}>Closed</p>
        <p className="mt-0.5 text-sm text-ink-500">
          {tracker.note}
          {received && !compact ? ` It was received on ${formatShortDateTimeInIndia(received)}.` : ""}
        </p>
      </div>
    </div>
  );
}

/**
 * The five steps of a load, with the one it has reached standing out and the time of each step
 * behind it. On a phone the steps run down the page; from a tablet up they run across it.
 */
function FullTracker({ tracker }: { tracker: Tracker }) {
  const last = tracker.steps.length - 1;
  return (
    <ol className="grid sm:grid-cols-5">
      {tracker.steps.map((step, index) => {
        const Icon = ICONS[step.id];
        const here = isHere(tracker, index);
        const reached = step.state !== "upcoming";
        // The stretch to the next step is travelled once the next step has been reached.
        const travelled = index < last && tracker.steps[index + 1].state !== "upcoming";
        return (
          <li
            key={step.id}
            aria-current={here ? "step" : undefined}
            className="relative flex gap-4 pb-7 last:pb-0 sm:flex-col sm:items-center sm:gap-0 sm:pb-0 sm:text-center"
          >
            {index < last ? (
              <span
                aria-hidden="true"
                className={cn(
                  // Phones: down from this step to the next. Wider: across to the next step's centre.
                  "absolute top-10 bottom-0 left-5 w-0.5 -translate-x-1/2 rounded-full",
                  "sm:top-5 sm:bottom-auto sm:left-1/2 sm:h-0.5 sm:w-full sm:translate-x-0 sm:-translate-y-1/2",
                  travelled ? "bg-navy-900" : "bg-frost-200",
                )}
              />
            ) : null}
            <span
              className={cn(
                "relative z-10 grid size-10 shrink-0 place-items-center rounded-full border-2 transition-colors",
                here
                  ? "border-navy-900 bg-navy-900 text-white ring-4 ring-ice-400/30"
                  : reached
                    ? "border-navy-900 bg-surface text-ice-700"
                    : "border-frost-300 bg-surface text-ink-300",
              )}
            >
              {reached && !here ? (
                <Check aria-hidden="true" className="size-4.5" strokeWidth={2.5} />
              ) : (
                <Icon aria-hidden="true" className="size-4.5" />
              )}
            </span>
            <div className="min-w-0 pt-0.5 sm:mt-3 sm:px-1.5 sm:pt-0">
              <p className={cn("text-sm", here ? "font-semibold text-ink-950" : reached ? "font-medium text-ink-900" : "text-ink-400")}>
                {step.label}
                <span className="sr-only">: {STATE_WORDS[step.state]}</span>
              </p>
              {step.at ? (
                <p className="mt-0.5 font-mono text-xs text-ink-500">{formatShortDateTimeInIndia(step.at)}</p>
              ) : step.state === "current" ? (
                <p className="mt-0.5 text-xs text-ink-500">Now</p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The same five steps as a slim rail, for a card: only the step reached is spelled out, beneath it. */
function CompactTracker({ tracker }: { tracker: Tracker }) {
  const last = tracker.steps.length - 1;
  const reachedIndex = tracker.steps.findLastIndex((step) => step.state !== "upcoming");
  const reached = tracker.steps[Math.max(0, reachedIndex)];
  const next = tracker.steps[reachedIndex + 1];
  return (
    <div>
      <ol className="flex items-center">
        {tracker.steps.map((step, index) => {
          const Icon = ICONS[step.id];
          const here = isHere(tracker, index);
          const done = step.state !== "upcoming";
          const travelled = index < last && tracker.steps[index + 1].state !== "upcoming";
          return (
            <li key={step.id} aria-current={here ? "step" : undefined} className="flex flex-1 items-center last:flex-none">
              <span
                className={cn(
                  "grid shrink-0 place-items-center rounded-full",
                  here
                    ? "size-7 bg-navy-900 text-white ring-4 ring-ice-400/30"
                    : done
                      ? "size-4 bg-navy-900 text-white"
                      : "size-4 border-2 border-frost-300 bg-surface",
                )}
              >
                {here ? (
                  <Icon aria-hidden="true" className="size-4" />
                ) : done ? (
                  <Check aria-hidden="true" className="size-2.5" strokeWidth={3.5} />
                ) : null}
                <span className="sr-only">
                  {step.label}: {STATE_WORDS[step.state]}
                </span>
              </span>
              {index < last ? (
                <span aria-hidden="true" className={cn("mx-1 h-0.5 flex-1 rounded-full", travelled ? "bg-navy-900" : "bg-frost-200")} />
              ) : null}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
        <span className="font-semibold text-ink-950">{STAGE_LABELS[tracker.stage]}</span>
        {/* In review and part delivered have no step of their own, so no time of their own either. */}
        {reached.at && tracker.stage === reached.id ? (
          <span className="font-mono text-xs text-ink-500">{formatShortDateTimeInIndia(reached.at)}</span>
        ) : null}
        {next && !tracker.complete ? <span className="ml-auto text-xs text-ink-500">Next: {next.label}</span> : null}
      </p>
    </div>
  );
}

/**
 * How far a load has come: Received, Booked, Truck allotted, On the road, Delivered. `compact`
 * is the slim form for a card on the overview; the full form is the request's own page.
 */
export function ProgressTracker({ tracker, compact = false, className }: { tracker: Tracker; compact?: boolean; className?: string }) {
  return (
    <div className={className} role="group" aria-label={`Progress: ${STAGE_LABELS[tracker.stage]}`}>
      {tracker.closed ? (
        <Closed tracker={tracker} compact={compact} />
      ) : compact ? (
        <CompactTracker tracker={tracker} />
      ) : (
        <FullTracker tracker={tracker} />
      )}
    </div>
  );
}
