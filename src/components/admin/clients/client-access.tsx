"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, Send } from "lucide-react";
import { resendClientLink, switchClientAccess, type ClientFormState } from "@/features/clients/actions";
import { describeLinkLifetime } from "@/features/clients/link-rules";
import { FormMessage } from "../form-parts";
import { secondaryButton } from "../ui";

/**
 * A client's portal access: email every address its link again, and switch the account off
 * (asking first) or back on. One change runs at a time, and its result shows underneath.
 */
export function ClientAccess({
  clientId,
  companyName,
  enabled,
  hasPassword,
  addressCount,
}: {
  clientId: string;
  companyName: string;
  /** False once the team has switched the account off. */
  enabled: boolean;
  hasPassword: boolean;
  addressCount: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<ClientFormState>({});
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"link" | "access" | null>(null);

  function run(key: "link" | "access", work: () => Promise<ClientFormState>) {
    if (pending) return;
    setBusy(key);
    setConfirming(false);
    startTransition(async () => {
      try {
        setState(await work());
      } catch {
        setState({ error: "Could not save. Check your connection and try again." });
      } finally {
        setBusy(null);
      }
    });
  }

  const everyAddress = addressCount === 1 ? "their address" : `all ${addressCount} addresses`;

  return (
    <div className="space-y-5">
      {enabled ? (
        <div>
          <p className="text-sm leading-6 text-ink-500">
            {hasPassword
              ? `Emails ${everyAddress} a link to choose a new password. It works for ${describeLinkLifetime("RESET")}, and using it signs the account out on every device.`
              : `Emails ${everyAddress} the link that sets the portal password. It works for ${describeLinkLifetime("INVITE")}.`}
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() => run("link", () => resendClientLink(clientId, null))}
            className={`${secondaryButton} mt-3`}
          >
            {busy === "link" ? (
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <Send aria-hidden="true" className="size-4" />
            )}
            {busy === "link" ? "Sending" : hasPassword ? "Send a password link" : "Resend portal link"}
          </button>
        </div>
      ) : null}

      <div className={enabled ? "border-t border-frost-200 pt-5" : undefined}>
        <p className="text-sm leading-6 text-ink-500">
          {enabled
            ? "Switch the account off to close the portal to this client. They are signed out at once and cannot sign in or ask for a link. Their requests stay, and the emails about them still go out."
            : "This account is switched off: nobody can sign in to the portal with it. Switched back on, they sign in with their last password."}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!enabled ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => run("access", () => switchClientAccess(clientId, true))}
              className={secondaryButton}
            >
              {busy === "access" ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : null}
              {busy === "access" ? "Switching on" : "Switch back on"}
            </button>
          ) : confirming ? (
            <>
              <span className="min-w-0 text-sm break-words text-ink-700">Close the portal to {companyName}?</span>
              <button
                type="button"
                onClick={() => run("access", () => switchClientAccess(clientId, false))}
                className="inline-flex h-11 items-center rounded-lg bg-danger px-4 text-sm font-semibold text-white hover:opacity-90"
              >
                Switch off
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="inline-flex h-11 items-center rounded-lg px-3 text-sm font-semibold text-ink-500 hover:text-ink-950"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirming(true)}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-danger/30 bg-danger-soft px-4 text-sm font-semibold text-danger transition-colors hover:border-danger disabled:cursor-progress disabled:opacity-60"
            >
              {busy === "access" ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : null}
              {busy === "access" ? "Switching off" : "Switch off portal access"}
            </button>
          )}
        </div>
      </div>

      <div className="empty:hidden">
        <FormMessage state={state} />
      </div>
    </div>
  );
}
