import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Plus } from "lucide-react";
import { ClientAccess } from "@/components/admin/clients/client-access";
import { ClientAddresses } from "@/components/admin/clients/client-addresses";
import { ClientDetailsForm, ClientNotesForm } from "@/components/admin/clients/client-details-form";
import { ClientStatusBadge } from "@/components/admin/clients/client-status-badge";
import { CopyButton } from "@/components/admin/copy-button";
import { IntentLink } from "@/components/admin/intent-link";
import { listedLoadSize } from "@/components/admin/requests/request-facts";
import { DedicatedBadge, StatusBadge } from "@/components/admin/status-badge";
import { card, primaryButton } from "@/components/admin/ui";
import { BAND_STYLES } from "@/components/band-styles";
import { siteUrl } from "@/config/site";
import { requireAdmin } from "@/features/auth/session";
import { CLIENT_LOGIN_PATH } from "@/features/clients/cookie";
import { getClientDetail, type ClientDetail, type ClientRequestRow } from "@/features/clients/data";
import { getSiteContent } from "@/features/content/data";
import { inboxQuery } from "@/features/quotes/filters";
import { cn } from "@/lib/cn";
import { formatDateTimeInIndia, formatIsoDayMonth, formatShortDateTimeInIndia } from "@/lib/dates";
import { formatInr } from "@/lib/format";
import { formatIndianMobile } from "@/lib/phone";

export const metadata: Metadata = {
  title: "Client",
};

// Renders complete on the server (one round trip): no skeleton flash.
export const instant = false;

const sectionTitle = "font-sans text-base font-semibold text-ink-950";

/** Column widths shared by the header row and every request on wide screens. */
const REQUEST_COLUMNS =
  "lg:grid-cols-[8rem_minmax(0,1.3fr)_minmax(0,1.1fr)_minmax(0,1fr)_6rem_6.5rem_7rem] lg:gap-x-4";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="caption text-ink-500">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-ink-950">{children}</dd>
    </div>
  );
}

/** "Pickup 9 Dec · Delivery 11 Dec", with whichever dates the request has. */
function describeDates(request: Pick<ClientRequestRow, "pickupDate" | "deliveryDate">): string {
  const parts = [
    request.pickupDate ? `Pickup ${formatIsoDayMonth(request.pickupDate)}` : null,
    request.deliveryDate ? `Delivery ${formatIsoDayMonth(request.deliveryDate)}` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(" · ") : "No dates yet";
}

function Requests({
  client,
  bandLabels,
  newRequest,
}: {
  client: ClientDetail;
  bandLabels: Record<ClientRequestRow["material"], string>;
  /** Where a request is entered for this client. Null while it is switched off. */
  newRequest: string | null;
}) {

  return (
    <section className={cn(card, "overflow-hidden")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div>
          <h2 className={sectionTitle}>
            Requests <span className="font-mono text-sm font-medium text-ink-500">{client.requestCount}</span>
          </h2>
          <p className="mt-0.5 text-sm text-ink-500">Everything filed under this client, newest first.</p>
        </div>
        {client.requests.length > 0 && newRequest ? (
          <Link
            href={newRequest}
            prefetch
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-frost-300 bg-surface px-3 text-sm font-medium text-ink-900 transition-colors hover:border-ink-400"
          >
            <Plus aria-hidden="true" className="size-4" />
            New request
          </Link>
        ) : null}
      </div>

      {client.requests.length === 0 ? (
        <div className="border-t border-frost-200 px-6 py-12 text-center">
          <p className="font-medium text-ink-950">No requests yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-ink-500">
            Requests they send from the portal or the website, and the ones the team enters for them, are
            listed here.
          </p>
          {newRequest ? (
            <Link href={newRequest} prefetch className={cn(primaryButton, "mt-5")}>
              <Plus aria-hidden="true" className="size-4" />
              New request for this client
            </Link>
          ) : null}
        </div>
      ) : (
        <>
          <div
            aria-hidden="true"
            className={cn("caption hidden border-y border-frost-200 bg-frost-50 px-6 py-2.5 text-ink-500 lg:grid", REQUEST_COLUMNS)}
          >
            <span>Reference</span>
            <span>Route</span>
            <span>Load</span>
            <span>Dates</span>
            <span className="text-right">Quote</span>
            <span>Status</span>
            <span className="text-right">Received</span>
          </div>
          <ul className="divide-y divide-frost-200 border-t border-frost-200 lg:border-t-0">
            {client.requests.map((request) => (
              <li key={request.id}>
                <IntentLink
                  href={`/desk/quotes/${request.id}`}
                  className={cn(
                    "grid gap-x-3 gap-y-1.5 px-5 py-3.5 transition-colors hover:bg-frost-50 focus-visible:bg-frost-50 sm:px-6 lg:items-center",
                    REQUEST_COLUMNS,
                  )}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-sm font-semibold text-ink-950">{request.reference}</span>
                    {/* The status sits beside the reference on phones, and in its own column on wide screens. */}
                    <span className="lg:hidden">
                      <StatusBadge status={request.status} />
                    </span>
                  </div>

                  <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-ink-950">
                    <span className="truncate">{request.originCity}</span>
                    <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-ink-400" />
                    <span className="sr-only">to</span>
                    <span className="truncate">{request.destinationCity}</span>
                  </p>

                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-700">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", BAND_STYLES[request.material].fill)} />
                      <span className="truncate">
                        {/* A dedicated booking nobody described has only its badge, as in the request list. */}
                        {[listedLoadSize(request), bandLabels[request.material]].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {request.dedicated ? <DedicatedBadge /> : null}
                    {request.viaPortal ? (
                      <span className="inline-flex h-5 items-center rounded bg-frost-100 px-1.5 text-[0.6875rem] font-semibold text-ink-600">
                        From portal
                      </span>
                    ) : null}
                  </div>

                  <p className="text-sm text-ink-500">{describeDates(request)}</p>

                  <p className={cn("text-sm text-ink-700 lg:text-right", request.quotedAmount === null && "hidden lg:block")}>
                    {request.quotedAmount === null ? (
                      <span className="text-ink-400">–</span>
                    ) : (
                      <span className="font-mono font-medium text-ink-950">{formatInr(request.quotedAmount)}</span>
                    )}
                  </p>

                  <div className="hidden lg:block">
                    <StatusBadge status={request.status} />
                  </div>

                  <p className="text-xs text-ink-500 lg:text-right lg:text-sm">
                    <span className="lg:sr-only">Received </span>
                    {formatShortDateTimeInIndia(request.createdAt)}
                  </p>
                </IntentLink>
              </li>
            ))}
          </ul>
          {client.requestCount > client.requests.length ? (
            <p className="border-t border-frost-200 px-6 py-3 text-sm text-ink-500">
              Showing the newest {client.requests.length} of {client.requestCount}.{" "}
              <Link
                href={`/desk${inboxQuery({ q: client.companyName })}`}
                className="font-semibold text-ice-700 underline underline-offset-4"
              >
                Search all requests for this company
              </Link>
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/** One client: its details, addresses, portal access, the team's notes and its requests. Admins only. */
export default async function ClientPage({ params }: PageProps<"/desk/clients/[id]">) {
  const { id } = await params;
  const [, client, { bands }] = await Promise.all([requireAdmin(), getClientDetail(id), getSiteContent()]);
  if (!client) notFound();

  const enabled = client.disabledAt === null;
  // The request form only offers clients that are switched on.
  const newRequest = enabled ? `/desk/new?client=${client.id}` : null;
  const portalUrl = `${siteUrl}${CLIENT_LOGIN_PATH}`;
  const bandLabels = { FROZEN: bands.FROZEN.label, CHILLED: bands.CHILLED.label, AMBIENT: bands.AMBIENT.label };

  return (
    <div className="space-y-6">
      <Link
        href="/desk/clients"
        prefetch
        className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ice-700 hover:text-ink-950"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Clients
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="min-w-0 text-2xl font-bold tracking-tight break-words text-ink-950">{client.companyName}</h1>
            <ClientStatusBadge status={client.status} />
          </div>
          <p className="mt-1 text-sm text-ink-500">
            {client.contactName} · <span className="font-mono">{formatIndianMobile(client.phone)}</span>
            {" · "}
            {client.source === "SELF"
              ? "Registered on the website"
              : client.createdBy
                ? `Added by ${client.createdBy.name}`
                : "Added by the team"}{" "}
            on {formatDateTimeInIndia(client.createdAt)}
          </p>
        </div>
        {newRequest ? (
          <Link href={newRequest} prefetch className={primaryButton}>
            <Plus aria-hidden="true" className="size-4" />
            New request for this client
          </Link>
        ) : (
          <p className="max-w-xs text-sm text-ink-500">
            Switched off. Switch it back on under Portal access to enter requests for this client.
          </p>
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-6">
          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={cn(sectionTitle, "mb-4")}>Details</h2>
            <ClientDetailsForm
              clientId={client.id}
              defaults={{
                companyName: client.companyName,
                contactName: client.contactName,
                phone: formatIndianMobile(client.phone),
                gstin: client.gstin ?? "",
                address: client.address ?? "",
                city: client.city ?? "",
                state: client.state ?? "",
              }}
            />
          </section>

          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={sectionTitle}>Internal notes</h2>
            <p className="mt-1 mb-4 text-sm text-ink-500">Only the team sees these. The portal never shows them.</p>
            <ClientNotesForm clientId={client.id} notes={client.notes ?? ""} />
          </section>
        </div>

        <div className="min-w-0 space-y-6">
          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={sectionTitle}>Email addresses</h2>
            <p className="mt-1 mb-4 text-sm text-ink-500">
              Any of them signs in to the portal, with the account&apos;s one password. Every email about
              their requests goes to all of them.
            </p>
            <ClientAddresses clientId={client.id} addresses={client.emails} canEmail={enabled} />
          </section>

          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={cn(sectionTitle, "mb-4")}>Portal access</h2>
            <dl className="mb-5 grid grid-cols-2 gap-4">
              <Fact label="Password">
                {client.hasPassword
                  ? client.activatedAt
                    ? `Set, first on ${formatShortDateTimeInIndia(client.activatedAt)}`
                    : "Set"
                  : "Not set yet"}
              </Fact>
              <Fact label="Last sign-in">
                {client.lastLoginAt ? formatShortDateTimeInIndia(client.lastLoginAt) : "Never"}
              </Fact>
              <Fact label="Invitation emailed">
                {client.invitedAt ? formatShortDateTimeInIndia(client.invitedAt) : "Not yet"}
              </Fact>
              <Fact label="Account">{enabled ? "On" : "Switched off"}</Fact>
            </dl>

            <div className="mb-5 rounded-lg bg-frost-50 p-3">
              <p className="caption text-ink-500">They sign in at</p>
              <p className="mt-1 font-mono text-sm break-all text-ink-950">{portalUrl}</p>
              <CopyButton text={portalUrl} label="Copy address" className="mt-2" />
            </div>

            <ClientAccess
              clientId={client.id}
              companyName={client.companyName}
              enabled={enabled}
              hasPassword={client.hasPassword}
              addressCount={client.emails.length}
            />
          </section>
        </div>
      </div>

      <Requests client={client} bandLabels={bandLabels} newRequest={newRequest} />
    </div>
  );
}
