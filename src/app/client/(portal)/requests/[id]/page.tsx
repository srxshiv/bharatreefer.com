import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Truck } from "lucide-react";
import { PendingHint } from "@/components/admin/pending-hint";
import { card } from "@/components/admin/ui";
import { BAND_STYLES } from "@/components/band-styles";
import { countOf } from "@/components/portal/format";
import { HelpCard } from "@/components/portal/help-card";
import { ProgressTracker } from "@/components/portal/progress-tracker";
import { DedicatedBadge, StageBadge } from "@/components/portal/status-badge";
import { TruckCard } from "@/components/portal/truck-card";
import { Timeline } from "@/components/portal/updates";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { getSiteContent } from "@/features/content/data";
import { getPortalRequest } from "@/features/portal/data";
import { STAGE_LABELS } from "@/features/portal/status";
import type { PortalRequestDetail } from "@/features/portal/types";
import { cn } from "@/lib/cn";
import { formatDateTimeInIndia, formatIsoDate } from "@/lib/dates";
import { DEDICATED_LABEL, formatInr, formatLoadSize } from "@/lib/format";

export const metadata: Metadata = {
  title: "Request",
};

// Renders complete on the server (one round trip): no skeleton flash.
export const instant = false;

const sectionTitle = "font-sans text-base font-semibold text-ink-950";

function Place({ label, city, state, end = false }: { label: string; city: string; state: string; end?: boolean }) {
  return (
    <div className={cn("min-w-0", end && "sm:text-right")}>
      <p className="caption text-ink-500">{label}</p>
      <p className="mt-1 truncate text-xl font-semibold text-ink-950">{city}</p>
      <p className="truncate text-sm text-ink-500">{state}</p>
    </div>
  );
}

/** One of the facts under the route, in a tile of equal size. */
function Fact({ label, children, detail }: { label: string; children: ReactNode; detail?: ReactNode }) {
  return (
    <div className="bg-surface px-5 py-4">
      <dt className="caption text-ink-500">{label}</dt>
      <dd className="mt-1.5 font-semibold text-ink-950">{children}</dd>
      {detail ? <dd className="mt-0.5 text-sm text-ink-500">{detail}</dd> : null}
    </div>
  );
}

const notSet = <span className="font-normal text-ink-500">Not set</span>;

/** What the Quote tile says: the amount, or why there is none yet. */
function quoteFact(request: PortalRequestDetail): { value: ReactNode; detail?: string } {
  if (request.quotedAmount !== null) return { value: <span className="font-mono">{formatInr(request.quotedAmount)}</span> };
  if (request.dedicated) return { value: <span className="font-normal text-ink-700">As agreed</span>, detail: "Dedicated booking" };
  if (request.status === "NEW" || request.status === "CONTACTED") {
    return { value: <span className="font-normal text-ink-700">On its way</span>, detail: "We will send it to you" };
  }
  return { value: <span className="font-normal text-ink-500">None</span> };
}

/**
 * One request, as far as its client may see it: how far it has come, the load, its trucks
 * with their live location, what was written on it, and everything that has happened. A
 * request that is not this client's is not found, like one that does not exist.
 */
export default async function RequestPage({ params }: PageProps<"/client/requests/[id]">) {
  const { id } = await params;
  const [request, { bands, business }] = await Promise.all([getPortalRequest(id), getSiteContent()]);
  if (!request) notFound();

  const band = bands[request.material];
  const quote = quoteFact(request);
  const showTrucks = request.status === "QUOTED" || request.trucks.length > 0;

  return (
    <div className="space-y-5">
      <Link
        href={`${CLIENT_HOME}/requests`}
        prefetch
        className="relative inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ice-700 hover:text-ink-950"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Requests
        <PendingHint className="inset-x-0 -bottom-0.5" />
      </Link>

      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-mono text-2xl font-semibold tracking-wide text-ink-950 sm:text-3xl">
            {request.reference}
          </h1>
          <StageBadge stage={request.stage} />
          {request.dedicated ? <DedicatedBadge /> : null}
        </div>
        <p className="mt-1.5 text-sm text-ink-500">
          {request.dedicated ? "Booked" : request.viaPortal ? "Sent from your portal" : "Received"} on{" "}
          {formatDateTimeInIndia(request.createdAt)}
        </p>
      </div>

      {/* The signature of the page: the five steps, and where this load is on them. */}
      <section aria-labelledby={`${request.id}-progress`} className={cn(card, "p-5 sm:p-7")}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id={`${request.id}-progress`} className="text-xl font-semibold tracking-tight text-ink-950">
            {STAGE_LABELS[request.stage]}
          </h2>
          <p className="caption text-ink-500">Progress</p>
        </div>
        {request.tracker.closed ? null : <p className="mt-1 max-w-2xl text-sm leading-6 text-ink-500">{request.tracker.note}</p>}
        <ProgressTracker tracker={request.tracker} className="mt-6" />
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {/* The load at a glance: where from, where to, and the facts around it. */}
          <section aria-labelledby={`${request.id}-load`} className={cn(card, "overflow-hidden")}>
            <h2 id={`${request.id}-load`} className="sr-only">
              Load
            </h2>
            <div className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(4rem,12rem)_minmax(0,1fr)] sm:items-center sm:p-6">
              <Place label="Loading from" city={request.originCity} state={request.originState} />
              <div aria-hidden="true" className="relative hidden h-px border-t border-dashed border-frost-400 sm:block">
                <Truck className="absolute -top-2.5 left-1/2 size-5 -translate-x-1/2 bg-surface px-0.5 text-ice-600" />
              </div>
              <span className="sr-only">to</span>
              <Place label="Unloading at" city={request.destinationCity} state={request.destinationState} end />
            </div>
            <dl className="grid grid-cols-2 gap-px border-t border-frost-200 bg-frost-200 sm:grid-cols-3 xl:grid-cols-5">
              <Fact label="Temperature" detail={band.range}>
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className={cn("size-2.5 rounded-full", BAND_STYLES[request.material].fill)} />
                  {band.label}
                </span>
              </Fact>
              <Fact label="Load" detail={request.dedicated && request.loadDescription ? DEDICATED_LABEL : undefined}>
                <span className={request.quantityKg === null ? undefined : "font-mono"}>{formatLoadSize(request)}</span>
              </Fact>
              <Fact label="Pickup">{request.pickupDate ? formatIsoDate(request.pickupDate) : notSet}</Fact>
              <Fact label="Delivery">{request.deliveryDate ? formatIsoDate(request.deliveryDate) : notSet}</Fact>
              <div className="col-span-2 sm:col-span-2 xl:col-span-1">
                <Fact label="Quote" detail={quote.detail}>
                  {quote.value}
                </Fact>
              </div>
            </dl>
            {request.notes ? (
              <div className="border-t border-frost-200 px-5 py-4 sm:px-6">
                <p className="caption text-ink-500">Notes on this request</p>
                <p className="mt-1 whitespace-pre-wrap text-ink-950">{request.notes}</p>
              </div>
            ) : null}
          </section>

          {showTrucks ? (
            <section className={cn(card, "p-5 sm:p-6")}>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className={sectionTitle}>{request.trucks.length === 1 ? "Your truck" : "Your trucks"}</h2>
                {request.trucks.length > 0 ? (
                  <span className="text-sm text-ink-500">{countOf(request.trucks.length, "truck")} allotted</span>
                ) : null}
              </div>
              {request.trucks.length > 0 ? (
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {request.trucks.map((truck) => (
                    <TruckCard key={truck.id} truck={truck} dedicated={request.dedicated} />
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm leading-6 text-ink-500">
                  No truck is allotted yet. As soon as one is, its number and driver show here and we email you.
                </p>
              )}
              {request.trucks.some((truck) => truck.state !== "delivered" && truck.trackingUrl === null) ? (
                <p className="mt-4 text-xs leading-5 text-ink-500">
                  A “Track live” button appears on a truck once its live location link is ready.
                </p>
              ) : null}
            </section>
          ) : null}
        </div>

        <div className="min-w-0 space-y-5">
          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={cn(sectionTitle, "mb-5")}>Updates</h2>
            <Timeline events={request.timeline} />
          </section>

          <HelpCard
            business={business}
            about={`request ${request.reference} (${request.originCity} to ${request.destinationCity})`}
          />
        </div>
      </div>
    </div>
  );
}
