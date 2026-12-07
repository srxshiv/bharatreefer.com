import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFootnote, AuthHeading, PortalAuthShell } from "@/components/portal/auth/auth-shell";
import { ClientForgotPasswordForm } from "@/components/portal/auth/forgot-password-form";
import { RedirectIfSignedIn } from "@/components/portal/auth/redirect-if-signed-in";
import { describeLinkLifetime } from "@/features/clients/link-rules";
import { getSiteContent } from "@/features/content/data";
import { formatIndianMobile } from "@/lib/phone";

export const metadata: Metadata = {
  title: "Get a sign-in link",
};

export default async function ClientForgotPasswordPage() {
  const { business } = await getSiteContent();

  return (
    <PortalAuthShell back="sign-in">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>

      <AuthHeading title="Get a link by email">
        Enter an email address on your company&apos;s account. We send it a link to choose a password,
        whether you forgot yours or have not set one yet.
      </AuthHeading>

      <div className="mt-8">
        <ClientForgotPasswordForm />
      </div>

      <AuthFootnote>
        <p>
          A link to replace a password works for {describeLinkLifetime("RESET")}; the one that sets up a new
          account, for {describeLinkLifetime("INVITE")}. Each works once.
        </p>
        <p>
          No email arriving? Look in your spam folder, or call us on{" "}
          <a href={`tel:${business.phone}`} className="font-semibold whitespace-nowrap text-ice-700 underline underline-offset-4">
            {formatIndianMobile(business.phone)}
          </a>
          .
        </p>
      </AuthFootnote>
    </PortalAuthShell>
  );
}
