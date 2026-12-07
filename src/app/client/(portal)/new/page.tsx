import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PendingHint } from "@/components/admin/pending-hint";
import { card } from "@/components/admin/ui";
import { HelpCard } from "@/components/portal/help-card";
import { PortalRequestForm } from "@/components/portal/new-request-form";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { requireClient } from "@/features/clients/session";
import { getSiteContent } from "@/features/content/data";
import { cn } from "@/lib/cn";
import { formatIndianMobile } from "@/lib/phone";

export const metadata: Metadata = {
  title: "New request",
};

// Renders complete on the server (one round trip): no skeleton flash.
export const instant = false;

const NEXT_STEPS = [
  { title: "We quote", body: (responseTime: string) => `Our desk comes back to you within ${responseTime}, with the price and the truck we suggest.` },
  { title: "You confirm", body: () => "Once you agree, the load is booked and shows here as Booked." },
  { title: "We allot the truck", body: () => "You get the truck's number, its driver and a live tracking link, here and by email." },
];

/** Where a client asks for a truck: the website's form, with their company's details already in it. */
export default async function NewRequestPage() {
  const [client, { fleet, bands, business }] = await Promise.all([requireClient(), getSiteContent()]);

  return (
    <div className="space-y-5">
      <Link
        href={CLIENT_HOME}
        prefetch
        className="relative inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ice-700 hover:text-ink-950"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Overview
        <PendingHint className="inset-x-0 -bottom-0.5" />
      </Link>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink-950">New request</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-ink-500">
          Tell us what needs to move. Your details are filled in from your account; change them here if someone else is
          the contact for this load.
        </p>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <PortalRequestForm
          fleet={fleet}
          bands={bands}
          contact={{
            contactName: client.contactName,
            // A request holds a shorter company name than an account can.
            companyName: client.companyName.slice(0, 100),
            phone: formatIndianMobile(client.phone),
            email: client.email,
          }}
          callUs={formatIndianMobile(business.phone)}
          responseTime={business.responseTime}
        />

        <div className="space-y-5">
          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className="font-sans text-base font-semibold text-ink-950">What happens next</h2>
            <ol className="mt-4 space-y-4">
              {NEXT_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ice-50 font-mono text-xs font-semibold text-ice-700">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink-950">{step.title}</p>
                    <p className="mt-0.5 text-sm leading-5 text-ink-500">{step.body(business.responseTime)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-4 border-t border-frost-200 pt-4 text-sm leading-6 text-ink-500">
              Every email about this request goes to{" "}
              {client.emails.length === 1 ? (
                <span className="break-all text-ink-700">{client.emails[0]}</span>
              ) : (
                `all ${client.emails.length} addresses on your account`
              )}
              .
            </p>
          </section>

          <HelpCard
            business={business}
            title="Rather talk it through?"
            body="Call or message our desk and we will enter the request for you. It shows up here all the same."
          />
        </div>
      </div>
    </div>
  );
}
