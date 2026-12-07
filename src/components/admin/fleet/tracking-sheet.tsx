"use client";

import { useId, useState, useTransition } from "react";
import { LoaderCircle, MessageCircle, Play, Send } from "lucide-react";
import { sendTrackingLinkAction } from "@/features/fleet/actions";
import { formatOnTruck } from "@/features/fleet/capacity";
import { formatPlate } from "@/features/fleet/plate";
import { isTrackingLinkFresh, parseTrackingUrl, trackingWhatsappMessage } from "@/features/fleet/tracking";
import type { FleetOutcome, FleetTruck } from "@/features/fleet/types";
import { cn } from "@/lib/cn";
import { formatKg } from "@/lib/format";
import { formatIndianMobile } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";
import { FormMessage } from "../form-parts";
import { input, label, primaryButton, secondaryButton } from "../ui";
import { NumberPlate } from "./number-plate";
import { tripSince } from "./trip-button";

const whatsappButton =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-frost-300 bg-surface px-2.5 text-xs font-semibold text-ink-900 transition-colors hover:border-ink-400";

const NO_LINK = "Paste the tracking link first. It starts with https://";

function customers(count: number): string {
  return count === 1 ? "1 customer" : `${count} customers`;
}

/** What to say once the trip has started: who is being emailed, and who is left for WhatsApp. */
function toldLine(reachable: number, total: number, withLink: boolean): string {
  const what = `that the truck is on the road${withLink ? ", with the tracking link" : ""}`;
  if (reachable === 0) return `No one on board has an email address${withLink ? ": send them the link on WhatsApp below" : ""}.`;
  if (reachable === total) return `${total === 1 ? "The customer is" : `All ${total} customers are`} being emailed ${what}.`;
  return `${reachable} of ${customers(total)} ${reachable === 1 ? "is" : "are"} being emailed ${what}. The rest have no email address${withLink ? ": send them the link on WhatsApp below" : ""}.`;
}

/** The panel's title: what it is about to do. Once the trip has started it is the link's panel. */
export function trackingSheetTitle(truck: FleetTruck, starting: boolean): string {
  return starting && truck.status === "AVAILABLE" ? "Start the trip" : "Send tracking link";
}

/** The line under the title: which truck this is. */
export function TrackingSheetTruck({ truck }: { truck: FleetTruck }) {
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-2">
      <NumberPlate plate={truck.plateNumber} />
      {truck.model ? <span>{truck.model}</span> : null}
    </span>
  );
}

/**
 * The truck, who has loads on it, and the trip's tracking link.
 *
 * Opened from Start trip (`starting`), the trip starts here: everyone with a load on board is
 * then emailed that the truck is on the road, to every address their request's emails go to,
 * with the link in the box when there is one. The sheet stays open afterwards, to send the link
 * on WhatsApp too, or by email if the trip started without one.
 *
 * Opened on its own, it sends the link: by email to everyone ticked, or on WhatsApp one by one.
 */
export function TrackingSheetBody({
  truck,
  starting,
  businessName,
  onStartTrip,
  onDone,
}: {
  truck: FleetTruck;
  starting: boolean;
  businessName: string;
  /**
   * Shows the trip started on the board straight away, then saves it. `trackingUrl` is what
   * the link box holds when it was changed (empty to remove the truck's saved link); left out,
   * the truck keeps the link it has.
   */
  onStartTrip: (trackingUrl?: string) => Promise<FleetOutcome>;
  onDone: () => void;
}) {
  const id = useId();
  // Starts from the truck's saved link while it is young enough to work.
  const [savedLink] = useState(truck.trackingUrl && isTrackingLinkFresh(truck.trackingUrlSetAt) ? truck.trackingUrl : "");
  const [link, setLink] = useState(savedLink);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<{ error?: string; success?: string }>({});
  // Starting the trip from this sheet: "starting" while the server answers, then "started",
  // when everyone has just been emailed. `startLink` is the link that email carried, if any.
  const [trip, setTrip] = useState<"idle" | "starting" | "started">("idle");
  const [startLink, setStartLink] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const typed = link.trim();
  const url = parseTrackingUrl(link);
  const plate = formatPlate(truck.plateNumber);
  const loads = truck.loads.filter((load) => load.visible);
  const reachable = loads.filter((load) => load.emails.length > 0);
  const recipients = reachable.filter((load) => !skipped.has(load.quoteId));
  const started = trip === "started";
  // The board shows the truck on its trip the moment Start is pressed, so "starting" keeps
  // this view until the server has answered.
  const toStart = starting && (trip === "starting" || (trip === "idle" && truck.status === "AVAILABLE"));
  // The link in the box already went to everyone with the "on the road" email.
  const alreadySent = started && url !== null && url === startLink;
  const wholeTruck = loads.length > 0 && loads.every((load) => load.dedicated);

  function toggle(quoteId: string) {
    setSkipped((current) => {
      const next = new Set(current);
      if (!next.delete(quoteId)) next.add(quoteId);
      return next;
    });
  }

  /** Starts the trip. The server then emails everyone on board, with the link when there is one. */
  function start() {
    if (pending) return;
    if (typed && !url) {
      setResult({ error: "That does not look like a web link. Correct it, or clear the box to start without one." });
      return;
    }
    setTrip("starting");
    startTransition(async () => {
      try {
        // Only a changed box is sent: untouched, the truck keeps the link it has.
        const outcome = await onStartTrip(typed === savedLink ? undefined : typed);
        if (!outcome.ok) {
          setTrip("idle");
          setResult({ error: outcome.error });
          return;
        }
        setTrip("started");
        setStartLink(url);
        setResult({ success: `${outcome.message} ${toldLine(reachable.length, loads.length, url !== null)}` });
      } catch {
        setTrip("idle");
        setResult({ error: "Could not save. Check your connection and try again." });
      }
    });
  }

  /** Emails the link to everyone ticked. */
  function send() {
    if (pending) return;
    if (!url) {
      setResult({ error: NO_LINK });
      return;
    }
    startTransition(async () => {
      try {
        const sent = await sendTrackingLinkAction(
          truck.id,
          url,
          recipients.map((load) => load.quoteId),
        );
        setResult(sent.ok ? { success: sent.message } : { error: sent.error });
      } catch {
        setResult({ error: "Could not send. Check your connection and try again." });
      }
    });
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-frost-50 p-3 text-sm text-ink-700">
        <p>
          <span className="font-semibold text-ink-950">
            {truck.status === "ON_TRIP" ? "On a trip." : "Loading at the depot."}
          </span>{" "}
          {truck.status === "ON_TRIP" && truck.tripStartedAt ? `${tripSince(truck.tripStartedAt)}. ` : null}
          {wholeTruck ? (
            <>The whole truck is booked for {customers(loads.length)}.</>
          ) : (
            <>
              <span className="font-mono">{formatKg(truck.usedKg)}</span> on board for {customers(loads.length)}.
            </>
          )}
        </p>
        {truck.driverName || truck.driverPhone ? (
          <p className="mt-1">
            Driver: {truck.driverName ?? "not named"}
            {truck.driverPhone ? <span className="ml-1.5 font-mono">{formatIndianMobile(truck.driverPhone)}</span> : null}
          </p>
        ) : null}
      </section>

      <div>
        <label htmlFor={`${id}-link`} className={label}>
          Tracking link
        </label>
        <input
          id={`${id}-link`}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={link}
          onChange={(event) => {
            setLink(event.target.value);
            setResult({});
          }}
          placeholder="https://"
          className={cn(input, "mt-1.5 font-mono text-sm")}
        />
        <p className={cn("mt-1.5 text-sm", typed && !url ? "text-danger" : "text-ink-500")}>
          {typed && !url
            ? "That does not look like a web link."
            : toStart
              ? "The live location link from the truck's GPS tracker, or a shared Google Maps location. It goes in the email and is saved on the truck."
              : "The live location link from the truck's GPS tracker, or a shared Google Maps location. Emailing it also saves it on the truck."}
        </p>
      </div>

      <section>
        <h3 className="caption text-ink-500">{toStart ? "On board" : "Send to"}</h3>
        {loads.length === 0 ? (
          <p className="mt-2 rounded-lg border border-dashed border-frost-300 px-4 py-5 text-center text-sm text-ink-500">
            Nothing is on this truck.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-frost-200 rounded-xl border border-frost-200 bg-surface">
            {loads.map((load) => {
              const who = load.companyName ?? load.contactName;
              const hasEmail = load.emails.length > 0;
              const details = (
                <>
                  <span className="block font-medium text-ink-950">
                    {who} <span className="ml-1 font-mono text-xs font-normal text-ink-500">{load.reference}</span>
                  </span>
                  <span className="block text-xs text-ink-500">
                    {load.companyName ? `${load.contactName} · ` : null}
                    {load.originCity} to {load.destinationCity} · {formatOnTruck(load)}
                  </span>
                  {load.loadDescription ? <span className="block text-xs text-ink-500">{load.loadDescription}</span> : null}
                  <span className="block text-xs break-words text-ink-700">
                    {hasEmail ? load.emails.join(", ") : "No email, WhatsApp only"}
                    <span className="ml-1.5 font-mono whitespace-nowrap text-ink-500">{formatIndianMobile(load.phone)}</span>
                  </span>
                </>
              );
              return (
                <li key={load.assignmentId} className="flex items-start gap-3 px-3 py-3">
                  {toStart ? (
                    <div className="min-w-0 flex-1">{details}</div>
                  ) : (
                    <>
                      <input
                        id={`${id}-${load.quoteId}`}
                        type="checkbox"
                        checked={hasEmail && !skipped.has(load.quoteId)}
                        disabled={!hasEmail}
                        onChange={() => toggle(load.quoteId)}
                        aria-label={hasEmail ? `Email ${who}` : `${who} has no email address`}
                        className="mt-1 size-4 shrink-0 accent-navy-900 disabled:opacity-40"
                      />
                      <label htmlFor={`${id}-${load.quoteId}`} className="min-w-0 flex-1">
                        {details}
                      </label>
                    </>
                  )}
                  {url ? (
                    <a
                      href={whatsappLink(load.phone, trackingWhatsappMessage(load, plate, url, businessName))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={whatsappButton}
                    >
                      <MessageCircle aria-hidden="true" className="size-4" />
                      WhatsApp
                    </a>
                  ) : (
                    <button type="button" onClick={() => setResult({ error: NO_LINK })} className={cn(whatsappButton, "text-ink-400")}>
                      <MessageCircle aria-hidden="true" className="size-4" />
                      WhatsApp
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="space-y-3">
        <FormMessage state={result} />
        {toStart ? (
          <>
            <p className="text-sm text-ink-500">
              {reachable.length === 0
                ? "No one on this truck has an email address. Start the trip, then send the link on WhatsApp."
                : `Starting the trip emails ${reachable.length === loads.length ? (loads.length === 1 ? "the customer" : `all ${loads.length} customers`) : `${reachable.length} of ${customers(loads.length)}`} that the truck is on the road${url ? ", with this link" : ". Add the link above to send it with the email, or send it later"}.`}
            </p>
            <button type="button" onClick={start} disabled={pending} aria-busy={pending} className={primaryButton}>
              {pending ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Play aria-hidden="true" className="size-4" />}
              {pending ? "Starting the trip" : url && reachable.length > 0 ? "Start trip and email the link" : "Start trip"}
            </button>
          </>
        ) : (
          <>
            {recipients.length > 0 ? null : (
              <p className="text-sm text-ink-500">
                {reachable.length > 0
                  ? "Tick a customer to email them, or send the link on WhatsApp."
                  : "No one on this truck has an email address. Send the link on WhatsApp."}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {recipients.length > 0 ? (
                <button type="button" onClick={send} disabled={pending} aria-busy={pending} className={alreadySent ? secondaryButton : primaryButton}>
                  {pending ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Send aria-hidden="true" className="size-4" />}
                  {pending ? "Sending" : `Email the link ${alreadySent ? "again " : ""}to ${customers(recipients.length)}`}
                </button>
              ) : null}
              {started ? (
                <button type="button" onClick={onDone} disabled={pending} className={alreadySent || recipients.length === 0 ? primaryButton : secondaryButton}>
                  Done
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
