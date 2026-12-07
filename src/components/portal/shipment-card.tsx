import { ArrowRight } from "lucide-react";
import { IntentLink } from "@/components/admin/intent-link";
import { card, secondaryButton } from "@/components/admin/ui";
import { BAND_STYLES } from "@/components/band-styles";
import type { MaterialId, TemperatureBandInfo } from "@/config/materials";
import { clientRequestPath } from "@/features/clients/cookie";
import type { PortalShipment } from "@/features/portal/types";
import { cn } from "@/lib/cn";
import { formatLoadSize } from "@/lib/format";
import { describeDates } from "./format";
import { ProgressTracker } from "./progress-tracker";
import { DedicatedBadge, StageBadge } from "./status-badge";
import { TrackLiveButton, TruckLine } from "./truck-card";

/** "Ludhiana → Mumbai", read out as "Ludhiana to Mumbai". */
export function Route({ from, to, className }: { from: string; to: string; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-x-2", className)}>
      <span className="min-w-0 truncate">{from}</span>
      <ArrowRight aria-hidden="true" className="size-[0.9em] shrink-0 text-ink-400" />
      <span className="sr-only">to</span>
      <span className="min-w-0 truncate">{to}</span>
    </span>
  );
}

/** "● Frozen · 4,000 kg · Delivery 11 Dec": the load in one line. */
export function LoadLine({
  request,
  bands,
  withYear = false,
  className,
}: {
  request: Pick<PortalShipment, "material" | "quantityKg" | "loadDescription" | "pickupDate" | "deliveryDate">;
  bands: Record<MaterialId, TemperatureBandInfo>;
  withYear?: boolean;
  className?: string;
}) {
  const dates = describeDates(request, withYear);
  return (
    <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink-500", className)}>
      <span className="inline-flex items-center gap-1.5 text-ink-700">
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", BAND_STYLES[request.material].fill)} />
        {bands[request.material].label}
      </span>
      <span aria-hidden="true">·</span>
      <span className={request.quantityKg === null ? undefined : "font-mono"}>{formatLoadSize(request)}</span>
      {dates ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{dates}</span>
        </>
      ) : null}
    </p>
  );
}

/**
 * A request under way, as a card on the overview: where it is going, how far it has come,
 * and the truck carrying it with its driver and live location.
 */
export function ShipmentCard({ shipment, bands }: { shipment: PortalShipment; bands: Record<MaterialId, TemperatureBandInfo> }) {
  const href = clientRequestPath(shipment.id);
  const onBoard = shipment.trucks.filter((truck) => truck.state !== "delivered");
  const live = onBoard.filter((truck) => truck.trackingUrl !== null);

  return (
    <li className={cn(card, "flex flex-col p-5 shadow-[0_1px_2px_rgb(1_39_84/0.04)]")}>
      <div className="flex flex-wrap items-center gap-2">
        <IntentLink href={href} className="rounded-sm font-mono text-sm font-semibold tracking-wide text-ink-700 hover:text-ice-700">
          {shipment.reference}
        </IntentLink>
        {shipment.dedicated ? <DedicatedBadge /> : null}
        <StageBadge stage={shipment.stage} className="ml-auto" />
      </div>

      <h3 className="mt-3 text-lg/snug font-semibold text-ink-950">
        <Route from={shipment.originCity} to={shipment.destinationCity} />
      </h3>
      <LoadLine request={shipment} bands={bands} className="mt-1" />

      <ProgressTracker tracker={shipment.tracker} compact className="mt-5" />

      {onBoard.length > 0 ? (
        <ul className="mt-4 space-y-2 border-t border-frost-200 pt-4">
          {onBoard.map((truck) => (
            <TruckLine key={truck.id} truck={truck} dedicated={shipment.dedicated} />
          ))}
        </ul>
      ) : null}

      <div className="mt-auto flex flex-wrap gap-2 pt-5">
        {live.map((truck) => (
          <TrackLiveButton
            key={truck.id}
            url={truck.trackingUrl ?? ""}
            plate={truck.plateNumber}
            named={live.length > 1}
            className="h-10 flex-1 whitespace-nowrap"
          />
        ))}
        <IntentLink href={href} className={cn(secondaryButton, "h-10 flex-1")}>
          View details
          <span className="sr-only"> of {shipment.reference}</span>
        </IntentLink>
      </div>
    </li>
  );
}
