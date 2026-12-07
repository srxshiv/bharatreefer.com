import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { AuthFootnote, AuthHeading, AuthLink, PortalAuthShell } from "@/components/portal/auth/auth-shell";
import { ClientSetPasswordForm } from "@/components/portal/auth/set-password-form";
import { CLIENT_FORGOT_PASSWORD_PATH, CLIENT_HOME, CLIENT_LOGIN_PATH } from "@/features/clients/cookie";
import { describeLinkLifetime } from "@/features/clients/link-rules";
import { getClient } from "@/features/clients/session";
import { findClientLink } from "@/features/clients/tokens";

export const metadata: Metadata = {
  title: "Choose your password",
};

/**
 * What the emailed link opens. A link that still works shows the form, worded for a new
 * account or for a reset, and says which address it will sign in. One that does not sends a
 * client who is signed in anyway on to their portal, and tells anyone else how to get another.
 */
async function SetPassword({ searchParams }: Pick<PageProps<"/client/set-password">, "searchParams">) {
  const { token } = await searchParams;
  const link = typeof token === "string" ? await findClientLink(token) : null;

  if (link && typeof token === "string") {
    const firstTime = link.purpose === "INVITE";
    return (
      <>
        <AuthHeading title={firstTime ? "Set up your client portal" : "Choose a new password"}>
          {firstTime ? "Choose a password for " : "For "}
          <span className="font-medium text-ink-950">{link.companyName}</span>
          {firstTime ? "’s account. " : "’s client portal. "}
          You will be signed in as <span className="font-medium break-all text-ink-950">{link.email}</span> as
          soon as it is saved.
        </AuthHeading>
        <div className="mt-8">
          <ClientSetPasswordForm token={token} email={link.email} firstTime={firstTime} />
        </div>
        <AuthFootnote>
          <p>
            Link not working? <AuthLink href={CLIENT_FORGOT_PASSWORD_PATH}>Get a new one by email</AuthLink>
          </p>
        </AuthFootnote>
      </>
    );
  }

  if (await getClient()) redirect(CLIENT_HOME);

  return (
    <>
      <AuthHeading title="This link no longer works">
        Each link works once: for {describeLinkLifetime("INVITE")} when it sets up a new account, for{" "}
        {describeLinkLifetime("RESET")} when it replaces a password.
      </AuthHeading>
      <p role="alert" className="mt-8 flex items-start gap-3 rounded-xl border border-danger/15 bg-danger-soft px-4 py-3 text-sm text-danger">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        This link has expired or was already used.
      </p>
      <AuthFootnote>
        <p>
          <AuthLink href={CLIENT_FORGOT_PASSWORD_PATH}>Email me a new link</AuthLink>
        </p>
        <p>
          Already chose a password, or a colleague chose it for your company&apos;s account?{" "}
          <AuthLink href={CLIENT_LOGIN_PATH}>Sign in</AuthLink> with it and your own email address.
        </p>
      </AuthFootnote>
    </>
  );
}

/** Holds the form's place while the link is checked, so the page does not jump when it arrives. */
function Checking() {
  return (
    <div aria-busy="true" className="mt-9 animate-pulse">
      <span className="sr-only">Checking your link</span>
      <div className="h-9 w-3/4 rounded-lg bg-frost-100" />
      <div className="mt-3 h-4 w-full rounded bg-frost-100" />
      <div className="mt-2 h-4 w-2/3 rounded bg-frost-100" />
      <div className="mt-8 h-12 rounded-xl bg-frost-100" />
      <div className="mt-5 h-12 rounded-xl bg-frost-100" />
      <div className="mt-5 h-12 rounded-xl bg-frost-200" />
    </div>
  );
}

export default function ClientSetPasswordPage({ searchParams }: PageProps<"/client/set-password">) {
  return (
    <PortalAuthShell back="sign-in">
      <Suspense fallback={<Checking />}>
        <SetPassword searchParams={searchParams} />
      </Suspense>
    </PortalAuthShell>
  );
}
