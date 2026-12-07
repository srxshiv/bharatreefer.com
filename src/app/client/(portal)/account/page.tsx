import type { ReactNode } from "react";
import type { Metadata } from "next";
import { card } from "@/components/admin/ui";
import { ChangePasswordForm, ContactForm } from "@/components/portal/account-forms";
import { getSiteContent } from "@/features/content/data";
import { getPortalAccount } from "@/features/portal/data";
import { cn } from "@/lib/cn";
import { formatIndianMobile } from "@/lib/phone";

export const metadata: Metadata = {
  title: "Account",
};

// Renders complete on the server (one round trip): no skeleton flash.
export const instant = false;

const sectionTitle = "font-sans text-base font-semibold text-ink-950";

function Detail({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="caption text-ink-500">{label}</dt>
      <dd className="mt-1 font-medium break-words text-ink-950">{children}</dd>
    </div>
  );
}

const none = <span className="font-normal text-ink-500">Not on file</span>;

/**
 * The client's own account: the company's details as we hold them, the contact they keep up
 * to date themselves, the addresses that can sign in, and the password.
 */
export default async function AccountPage() {
  const [account, { business }] = await Promise.all([getPortalAccount(), getSiteContent()]);
  const callUs = formatIndianMobile(business.phone);
  const place = [account.city, account.state].filter(Boolean).join(", ");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink-950">Account</h1>
        <p className="mt-1 text-sm text-ink-500">Your company&apos;s details, who can sign in, and your password.</p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={sectionTitle}>Company</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <Detail label="Company name" wide>
                {account.companyName}
              </Detail>
              <Detail label="GSTIN">{account.gstin ? <span className="font-mono">{account.gstin}</span> : none}</Detail>
              <Detail label="City and state">{place || none}</Detail>
              <Detail label="Address" wide>
                {account.address ? <span className="whitespace-pre-wrap">{account.address}</span> : none}
              </Detail>
            </dl>
            <p className="mt-5 rounded-lg bg-frost-50 px-3.5 py-3 text-sm leading-6 text-ink-600">
              These are on our records and your paperwork, so we change them for you. Call us on{" "}
              <a href={`tel:${business.phone}`} className="font-mono font-medium whitespace-nowrap text-ice-700 hover:underline">
                {callUs}
              </a>{" "}
              or write to{" "}
              <a href={`mailto:${business.email}?subject=${encodeURIComponent("Change our company details")}`} className="font-medium break-all text-ice-700 hover:underline">
                {business.email}
              </a>
              .
            </p>
          </section>

          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={sectionTitle}>Your contact</h2>
            <p className="mt-1 mb-4 text-sm text-ink-500">
              Who we ask for, and the mobile we call about your loads. New requests start with these filled in.
            </p>
            <ContactForm contactName={account.contactName} phone={formatIndianMobile(account.phone)} />
          </section>
        </div>

        <div className="space-y-6">
          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={sectionTitle}>Sign-in addresses</h2>
            <p className="mt-1 text-sm text-ink-500">
              Each of these can sign in with the account&apos;s password, and each gets every email about your requests.
            </p>
            <ul className="mt-4 divide-y divide-frost-200 rounded-lg border border-frost-200">
              {account.emails.map((address) => (
                <li key={address.email} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-3">
                  <span className="min-w-0 flex-1 font-medium break-all text-ink-950">{address.email}</span>
                  {address.isPrimary ? (
                    <span className="inline-flex h-6 items-center rounded-md bg-frost-200 px-2 text-xs font-semibold text-ink-900">Primary</span>
                  ) : null}
                  {address.email === account.signedInAs ? (
                    <span className="inline-flex h-6 items-center rounded-md bg-success-soft px-2 text-xs font-semibold text-success">
                      Signed in here
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm leading-6 text-ink-500">
              To add or remove an address, call us on{" "}
              <a href={`tel:${business.phone}`} className="font-mono font-medium whitespace-nowrap text-ice-700 hover:underline">
                {callUs}
              </a>
              .
            </p>
          </section>

          <section className={cn(card, "p-5 sm:p-6")}>
            <h2 className={sectionTitle}>Change password</h2>
            <p className="mt-1 mb-4 text-sm text-ink-500">
              One password for the whole account. Changing it signs out every other device, so tell the colleagues who
              sign in with the other addresses.
            </p>
            <ChangePasswordForm />
          </section>
        </div>
      </div>
    </div>
  );
}
