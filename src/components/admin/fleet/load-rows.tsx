"use client";

import { ArrowRight } from "lucide-react";
import { BAND_STYLES } from "@/components/band-styles";
import { formatOnTruck } from "@/features/fleet/capacity";
import { isDueOrOverdue, shownDay } from "@/features/fleet/dates";
import type { FleetLoad } from "@/features/fleet/types";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth } from "@/lib/dates";
import { formatKg } from "@/lib/format";
import { IntentLink } from "../intent-link";

const rowButton =
  "inline-flex h-7 items-center rounded-md px-2 text-xs font-semibold transition-colors disabled:pointer-events-none disabled:opacity-40";

/**
 * The loads on a truck, each with what it is and, for admins, buttons to move it or take it
 * off. A dedicated booking reads "Whole truck" where a weighed load gives its kilograms, with
 * what was written about it underneath. A load staff may not see in full shows only its weight
 * (or that it has the whole truck) and its temperature.
 */
export function LoadRows({
  loads,
  bandLabels,
  canManage,
  today,
  onMove,
  onRemove,
  className,
}: {
  loads: FleetLoad[];
  bandLabels: Record<FleetLoad["material"], string>;
  canManage: boolean;
  /** India date, "YYYY-MM-DD": a load whose first date is today or has passed is flagged. */
  today: string;
  onMove: (load: FleetLoad, anchor: HTMLElement) => void;
  onRemove: (load: FleetLoad) => void;
  className?: string;
}) {
  return (
    <ul className={cn("divide-y divide-frost-200", className)}>
      {loads.map((load) => {
        const saving = load.assignmentId.startsWith("pending-");
        const part = load.quantityKg !== null && load.loadKg < load.quantityKg;
        if (!load.visible) {
          return (
            <li key={load.assignmentId} className="flex items-center gap-2.5 py-2">
              <span aria-hidden="true" className={cn("h-8 w-1 shrink-0 rounded-full", BAND_STYLES[load.material].fill)} />
              <div className="min-w-0 flex-1">
                <p className={cn("text-xs font-semibold text-ink-950", !load.dedicated && "font-mono")}>{formatOnTruck(load)}</p>
                <p className="truncate text-[0.7rem] text-ink-500">Another customer · {bandLabels[load.material]}</p>
              </div>
            </li>
          );
        }
        const day = shownDay(load);
        const due = isDueOrOverdue(load, today);
        const who = load.companyName ?? load.contactName;
        return (
          <li key={load.assignmentId} className="flex items-center gap-2.5 py-2">
            <span aria-hidden="true" className={cn("w-1 shrink-0 self-stretch rounded-full", BAND_STYLES[load.material].fill)} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <IntentLink
                  href={`/desk/quotes/${load.quoteId}`}
                  className="font-mono text-xs font-semibold text-ink-950 hover:text-ice-700"
                >
                  {load.reference}
                </IntentLink>
                <span className={cn("text-xs font-semibold text-ink-950", !load.dedicated && "font-mono")}>{formatOnTruck(load)}</span>
                {part && load.quantityKg !== null ? <span className="text-[0.7rem] text-ink-500">of {formatKg(load.quantityKg)}</span> : null}
              </p>
              <p className="truncate text-[0.7rem] text-ink-500" title={load.companyName ? `${load.companyName} (${load.contactName})` : undefined}>
                {load.originCity} <ArrowRight aria-label="to" className="inline size-3" /> {load.destinationCity} ·{" "}
                {bandLabels[load.material]} · {who}
              </p>
              {day || load.loadDescription ? (
                <p className="truncate text-[0.7rem] text-ink-500" title={load.loadDescription ?? undefined}>
                  {day ? (
                    <span className={cn(due && "font-semibold text-saffron-600")}>
                      {day.kind === "delivery" ? "Delivery" : "Pickup"} {formatIsoDayMonth(day.date)}
                    </span>
                  ) : null}
                  {day && load.loadDescription ? " · " : null}
                  {load.loadDescription}
                </p>
              ) : null}
            </div>
            {canManage ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={(event) => onMove(load, event.currentTarget)}
                  className={cn(rowButton, "text-ice-700 hover:bg-ice-50")}
                >
                  Move
                  <span className="sr-only"> {load.reference} to another truck</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onRemove(load)}
                  className={cn(rowButton, "text-ink-500 hover:bg-danger-soft hover:text-danger")}
                >
                  Remove
                  <span className="sr-only"> {load.reference} from this truck</span>
                </button>
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
