import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthFootnote, AuthHeading, AuthLink, PortalAuthShell } from "@/components/portal/auth/auth-shell";
import { ClientLoginForm } from "@/components/portal/auth/login-form";
import { RedirectIfSignedIn } from "@/components/portal/auth/redirect-if-signed-in";
import { CLIENT_FORGOT_PASSWORD_PATH, CLIENT_REGISTER_PATH } from "@/features/clients/cookie";
import { getSiteContent } from "@/features/content/data";

export const metadata: Metadata = {
  title: "Sign in",
};

export default async function ClientLoginPage() {
  const { business } = await getSiteContent();

  return (
    <PortalAuthShell>
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>

      <AuthHeading title="Sign in to your portal">
        Use any email address on your company&apos;s account, with the account&apos;s password.
      </AuthHeading>

      <ClientLoginForm className="mt-8" />

      <AuthFootnote>
        <p>
          Forgot your password, or signing in for the first time?{" "}
          <AuthLink href={CLIENT_FORGOT_PASSWORD_PATH}>Get a link by email</AuthLink>
        </p>
        <p>
          New to {business.name}? <AuthLink href={CLIENT_REGISTER_PATH}>Register your company</AuthLink>
        </p>
      </AuthFootnote>
    </PortalAuthShell>
  );
}
