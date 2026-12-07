import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, Hourglass, PackageCheck, Truck, type LucideIcon } from "lucide-react";
import { PendingHint } from "@/components/admin/pending-hint";
import { card } from "@/components/admin/ui";
import { MonthlyChart, StatusChart } from "@/components/portal/charts";
import { FirstRequest, NewRequestLink } from "@/components/portal/first-request";
import { countOf } from "@/components/portal/format";
import { ShipmentCard } from "@/components/portal/shipment-card";
import { UpdatesFeed } from "@/components/portal/updates";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { requireClient } from "@/features/clients/session";
import { getSiteContent } from "@/features/content/data";
import { getPortalOverview } from "@/features/portal/data";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Overview",
};

// Renders complete on the server (one round trip): no skeleton flash. The bar at the top of
// the portal shows a click was registered.
export const instant = false;

const sectionTitle = "font-sans text-lg font-semibold tracking-tight text-ink-950";

/** One of the four figures at the top: a name, the number, and a line on what it counts. */
function StatTile({
  label,
  value,
  hint,
  Icon,
  lead = false,
}: {
  label: string;
  value: number;
  hint: string;
  Icon: LucideIcon;
  /** The tile the others add up to. */
  lead?: boolean;
}) {
  return (
    <div className={cn("rounded-xl border p-4 sm:p-5", lead ? "border-navy-900 bg-navy-900 text-white" : "border-frost-200 bg-surface")}>
      <dt className={cn("flex items-center justify-between gap-2 text-sm font-medium", lead ? "text-white/85" : "text-ink-600")}>
        {label}
        <Icon aria-hidden="true" className={cn("size-4.5 shrink-0", lead ? "text-white/70" : "text-ice-600")} />
      </dt>
      {/* Proportional figures: the page's tabular ones look loose at this size. */}
      <dd className={cn("mt-2 text-3xl font-semibold tracking-tight [font-feature-settings:'tnum'_0] sm:text-4xl", lead ? "text-white" : "text-ink-950")}>
        {new Intl.NumberFormat("en-IN").format(value)}
      </dd>
      <dd className={cn("mt-1 text-xs leading-5", lead ? "text-white/75" : "text-ink-500")}>{hint}</dd>
    </div>
  );
}

function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className={sectionTitle}>{title}</h2>
      {children}
    </div>
  );
}

function AllRequestsLink({ children }: { children: ReactNode }) {
  return (
    <Link
      href={`${CLIENT_HOME}/requests`}
      prefetch
      className="relative inline-flex items-center gap-1 rounded-sm text-sm font-medium text-ice-700 hover:text-ink-950"
    >
      {children}
      <ArrowRight aria-hidden="true" className="size-4" />
      <PendingHint className="inset-x-0 -bottom-0.5" />
    </Link>
  );
}

/**
 * The portal's first page: where the client's loads stand right now, the ones under way with
 * their trucks, the last six months in numbers and the latest news.
 */
export default async function OverviewPage() {
  const [client, overview, { bands }] = await Promise.all([requireClient(), getPortalOverview(), getSiteContent()]);
  const { totals, counts, active, months, feed } = overview;
  const firstName = client.contactName.trim().split(/\s+/)[0] || client.companyName;
  const hiddenActive = totals.active - active.length;

  return (
    <div className="space-y-8 sm:space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="caption text-ink-500">{client.companyName}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink-950 sm:text-3xl">
            {overview.greeting}, {firstName}
          </h1>
          <p className="mt-1 text-ink-500">
            {totals.all === 0
              ? "Welcome to your portal."
              : totals.active === 0
                ? "Nothing is on the move right now."
                : `${countOf(totals.active, "load")} under way.`}
          </p>
        </div>
        {totals.all > 0 ? <NewRequestLink /> : null}
      </div>

      {totals.all === 0 ? (
        <FirstRequest />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatTile lead label="Active shipments" value={totals.active} hint="Everything not yet delivered" Icon={Truck} />
            <StatTile label="Awaiting our quote" value={totals.awaitingQuote} hint="Received or in review" Icon={Hourglass} />
            <StatTile label="Booked" value={totals.booked} hint="Price and dates agreed" Icon={ClipboardCheck} />
            <StatTile label="Delivered" value={totals.delivered} hint="Completed, all time" Icon={PackageCheck} />
          </dl>

          <section className="space-y-4">
            <SectionHeading title="Active shipments">
              <AllRequestsLink>All requests</AllRequestsLink>
            </SectionHeading>
            {active.length > 0 ? (
              <>
                <ul className="grid gap-4 lg:grid-cols-2">
                  {active.map((shipment) => (
                    <ShipmentCard key={shipment.id} shipment={shipment} bands={bands} />
                  ))}
                </ul>
                {hiddenActive > 0 ? (
                  <p className="text-sm text-ink-500">
                    And {countOf(hiddenActive, "more load")} under way. <AllRequestsLink>See them all</AllRequestsLink>
                  </p>
                ) : null}
              </>
            ) : (
              <div className={cn(card, "flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between")}>
                <div>
                  <p className="font-medium text-ink-950">Nothing on the move right now.</p>
                  <p className="mt-1 text-sm text-ink-500">Every request you sent has been delivered or closed. Need another truck?</p>
                </div>
                <NewRequestLink className="shrink-0" />
              </div>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section className={cn(card, "p-5 sm:p-6")}>
              <h2 className={sectionTitle}>Requests per month</h2>
              <p className="mt-1 text-sm text-ink-500">The last six months, by temperature.</p>
              <MonthlyChart months={months} bands={bands} className="mt-4" />
            </section>

            <section className={cn(card, "p-5 sm:p-6")}>
              <h2 className={sectionTitle}>Where they stand</h2>
              <p className="mt-1 text-sm text-ink-500">{countOf(totals.all, "request")} in all.</p>
              <StatusChart counts={counts} className="mt-5" />
            </section>
          </div>

          <section className={cn(card, "p-5 sm:p-6")}>
            <SectionHeading title="Recent updates">
              <p className="text-sm text-ink-500">Across all your requests</p>
            </SectionHeading>
            <div className="mt-3">
              <UpdatesFeed events={feed} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
