import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFootnote, AuthHeading, AuthLink, PortalAuthShell } from "@/components/portal/auth/auth-shell";
import { RedirectIfSignedIn } from "@/components/portal/auth/redirect-if-signed-in";
import { ClientRegisterForm } from "@/components/portal/auth/register-form";
import { CLIENT_LOGIN_PATH } from "@/features/clients/cookie";
import { getSiteContent } from "@/features/content/data";
import { formatIndianMobile } from "@/lib/phone";

export const metadata: Metadata = {
  title: "Register your company",
};

export default async function ClientRegisterPage() {
  const { business } = await getSiteContent();

  return (
    <PortalAuthShell back="sign-in">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>

      <AuthHeading title="Register your company">
        One account for your company with {business.name}: follow your shipments, see your quotes and
        send new requests.
      </AuthHeading>

      <div className="mt-8">
        <ClientRegisterForm helpPhone={formatIndianMobile(business.phone)} />
      </div>

      <AuthFootnote>
        <p>
          Already have an account? <AuthLink href={CLIENT_LOGIN_PATH}>Sign in</AuthLink>
        </p>
      </AuthFootnote>
    </PortalAuthShell>
  );
}
