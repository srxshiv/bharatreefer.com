"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CircleAlert, Phone, RotateCw } from "lucide-react";
import { primaryButton, secondaryButton } from "@/components/admin/ui";
import { useBusiness } from "@/components/site/site-context";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { formatIndianMobile } from "@/lib/phone";

/**
 * Shown inside the portal, under its menu, when a page fails on the server. "Try again"
 * renders the page again; when the error repeats, a reload or the overview is the way out, and
 * the desk's number is there for a load that cannot wait. The reference matches the error in
 * the server logs.
 */
export default function PortalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const business = useBusiness();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="max-w-xl py-6">
      <p className="flex items-center gap-2 text-sm font-semibold text-danger">
        <CircleAlert aria-hidden="true" className="size-4" />
        Something went wrong
      </p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink-950">This page could not load.</h1>
      <p className="mt-2 leading-7 text-ink-600">
        Nothing has happened to your requests: we only failed to show them. Try again in a moment. If you need to
        know about a load right now, call us.
      </p>
      {process.env.NODE_ENV !== "production" ? (
        <pre className="mt-4 overflow-x-auto rounded-lg bg-frost-100 p-3 text-xs whitespace-pre-wrap text-ink-700">{error.message}</pre>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" onClick={() => retry()} className={primaryButton}>
          <RotateCw aria-hidden="true" className="size-4" />
          Try again
        </button>
        <button type="button" onClick={() => window.location.reload()} className={secondaryButton}>
          Reload page
        </button>
        <Link href={CLIENT_HOME} className={secondaryButton}>
          Go to the overview
        </Link>
        <a href={`tel:${business.phone}`} className={`${secondaryButton} font-mono`}>
          <Phone aria-hidden="true" className="size-4" />
          {formatIndianMobile(business.phone)}
        </a>
      </div>
      {error.digest ? (
        <p className="mt-6 text-sm text-ink-500">
          Reference <code className="rounded bg-frost-100 px-1.5 py-0.5 font-mono text-ink-700">{error.digest}</code>
        </p>
      ) : null}
    </div>
  );
}
