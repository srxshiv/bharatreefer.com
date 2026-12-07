import { ChevronRight } from "lucide-react";
import { IntentLink } from "@/components/admin/intent-link";
import type { MaterialId, TemperatureBandInfo } from "@/config/materials";
import { clientRequestPath } from "@/features/clients/cookie";
import type { PortalRequest } from "@/features/portal/types";
import { formatDateTimeInIndia } from "@/lib/dates";
import { formatInr } from "@/lib/format";
import { LoadLine, Route } from "./shipment-card";
import { DedicatedBadge, StageBadge } from "./status-badge";

/**
 * One request in the list: its reference and when it was sent, where it is going, what it
 * carries, where it stands and what was quoted. The whole row opens the request.
 */
export function RequestRow({ request, bands }: { request: PortalRequest; bands: Record<MaterialId, TemperatureBandInfo> }) {
  return (
    <li>
      <IntentLink
        href={clientRequestPath(request.id)}
        className="group/row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-4 transition-colors hover:bg-frost-50 sm:px-5 md:grid-cols-[10.5rem_minmax(0,1fr)_auto_1.25rem]"
      >
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold tracking-wide text-ink-950">{request.reference}</p>
          <p className="mt-0.5 text-xs text-ink-500">
            <span className="sr-only">Sent </span>
            {formatDateTimeInIndia(request.createdAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5 md:order-3 md:w-44 md:flex-col md:items-end md:gap-1">
          <span className="flex flex-wrap justify-end gap-1.5">
            {request.dedicated ? <DedicatedBadge /> : null}
            <StageBadge stage={request.stage} />
          </span>
          {request.quotedAmount !== null ? (
            <span className="font-mono text-sm font-semibold text-ink-950">
              <span className="sr-only">Quote </span>
              {formatInr(request.quotedAmount)}
            </span>
          ) : null}
        </div>

        <div className="col-span-2 min-w-0 md:order-2 md:col-span-1">
          <p className="font-semibold text-ink-950">
            <Route from={request.originCity} to={request.destinationCity} />
          </p>
          <LoadLine request={request} bands={bands} withYear className="mt-0.5" />
        </div>

        <ChevronRight
          aria-hidden="true"
          className="hidden size-5 text-ink-300 transition-transform group-hover/row:translate-x-0.5 group-hover/row:text-ice-600 md:order-4 md:block"
        />
      </IntentLink>
    </li>
  );
}
