import { MapPinned, Phone, UserRound } from "lucide-react";
import { NumberPlate } from "@/components/admin/fleet/number-plate";
import { primaryButton } from "@/components/admin/ui";
import { formatOnTruck } from "@/features/fleet/capacity";
import { formatPlate } from "@/features/fleet/plate";
import type { PortalTruck } from "@/features/portal/types";
import { cn } from "@/lib/cn";
import { formatShortDateTimeInIndia } from "@/lib/dates";
import { formatCapacity } from "@/lib/format";
import { formatIndianMobile } from "@/lib/phone";

/** What the truck is doing with the load, and since when. */
function truckState(truck: PortalTruck): { label: string; since: string | null; tone: string } {
  if (truck.state === "delivered") {
    return {
      label: "Delivered",
      since: truck.deliveredAt ? formatShortDateTimeInIndia(truck.deliveredAt) : null,
      tone: "text-success",
    };
  }
  if (truck.state === "on-the-road") {
    return {
      label: "On the road",
      since: truck.tripStartedAt ? `since ${formatShortDateTimeInIndia(truck.tripStartedAt)}` : null,
      tone: "text-ice-700",
    };
  }
  return { label: "Allotted", since: formatShortDateTimeInIndia(truck.allottedAt), tone: "text-success" };
}

/** How much of the request this truck carries: its weight, or the whole truck for a dedicated booking. */
function share(truck: PortalTruck, dedicated: boolean): string {
  return formatOnTruck({ loadKg: truck.loadKg, dedicated });
}

/**
 * The button that opens the truck's live location. Only shown while the load is on board and
 * the link works. `named` writes the plate on it, for when a request has several trucks out.
 */
export function TrackLiveButton({
  url,
  plate,
  named = false,
  className,
}: {
  url: string;
  /** As stored: "HR55AR6518". */
  plate: string;
  named?: boolean;
  className?: string;
}) {
  const printed = formatPlate(plate);
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={cn(primaryButton, className)}>
      <MapPinned aria-hidden="true" className="size-4 shrink-0" />
      {named ? (
        <span className="font-mono">Track {printed}</span>
      ) : (
        <>
          Track live
          <span className="sr-only"> truck {printed}</span>
        </>
      )}
      <span className="sr-only">, opens in a new tab</span>
    </a>
  );
}

/**
 * One truck carrying a request, on the request's own page: its plate and size, how much of
 * the load it has, what it is doing, its driver while the load is on board, and its live
 * location when there is a working link.
 */
export function TruckCard({ truck, dedicated }: { truck: PortalTruck; dedicated: boolean }) {
  const state = truckState(truck);
  return (
    <li className="flex flex-col rounded-xl border border-frost-200 bg-frost-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <NumberPlate plate={truck.plateNumber} size="lg" />
        <span className="font-mono text-sm font-semibold text-ink-950">{share(truck, dedicated)}</span>
      </div>
      <p className="mt-3 text-sm text-ink-500">
        <span className={cn("font-semibold", state.tone)}>{state.label}</span>
        {state.since ? <span className="font-mono text-xs whitespace-nowrap"> {state.since}</span> : null}
        {" · "}
        <span className="whitespace-nowrap">{formatCapacity(truck.capacityKg)} truck</span>
      </p>

      {truck.driverName || truck.driverPhone ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-frost-200 pt-3 text-sm">
          <span className="inline-flex min-w-0 items-center gap-2 text-ink-900">
            <UserRound aria-hidden="true" className="size-4 shrink-0 text-ink-400" />
            <span className="truncate">{truck.driverName ?? "Driver"}</span>
          </span>
          {truck.driverPhone ? (
            <a href={`tel:${truck.driverPhone}`} className="inline-flex items-center gap-1.5 font-mono font-medium text-ice-700 hover:underline">
              <Phone aria-hidden="true" className="size-4" />
              {formatIndianMobile(truck.driverPhone)}
            </a>
          ) : null}
        </div>
      ) : null}

      {truck.trackingUrl ? (
        <div className="mt-auto pt-4">
          <TrackLiveButton url={truck.trackingUrl} plate={truck.plateNumber} className="w-full" />
        </div>
      ) : null}
    </li>
  );
}

/** The same truck in one line, for a card on the overview. */
export function TruckLine({ truck, dedicated }: { truck: PortalTruck; dedicated: boolean }) {
  const state = truckState(truck);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <NumberPlate plate={truck.plateNumber} />
      <span className={cn("font-semibold", state.tone)}>{state.label}</span>
      <span className="text-ink-500">{share(truck, dedicated)}</span>
      {truck.driverName ? <span className="min-w-0 truncate text-ink-700">{truck.driverName}</span> : null}
      {truck.driverPhone ? (
        <a href={`tel:${truck.driverPhone}`} className="inline-flex items-center gap-1 font-mono text-ice-700 hover:underline">
          <Phone aria-hidden="true" className="size-3.5" />
          {formatIndianMobile(truck.driverPhone)}
        </a>
      ) : null}
    </li>
  );
}
