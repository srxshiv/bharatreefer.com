import Link from "next/link";
import { primaryButton, secondaryButton } from "@/components/admin/ui";
import { CLIENT_HOME } from "@/features/clients/cookie";

/**
 * Shown inside the portal, under its menu, for a request that is not on this account. The
 * same page answers for a request that does not exist, so it says nothing about which it is.
 */
export default function PortalNotFound() {
  return (
    <div className="py-16 text-center">
      <p className="caption text-ink-400">Not found</p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink-950">We could not find that request</h1>
      <p className="mx-auto mt-2 max-w-md text-ink-500">
        The link may be incomplete, or the request is on another account. Everything on your account is in your list.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href={`${CLIENT_HOME}/requests`} className={primaryButton}>
          Your requests
        </Link>
        <Link href={CLIENT_HOME} className={secondaryButton}>
          Overview
        </Link>
      </div>
    </div>
  );
}
