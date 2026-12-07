import { IntentLink } from "@/components/admin/intent-link";
import { clientRequestPath } from "@/features/clients/cookie";
import type { TimelineEvent } from "@/features/portal/timeline";
import type { FeedEvent } from "@/features/portal/types";
import { formatDateTimeInIndia, formatShortDateTimeInIndia } from "@/lib/dates";
import { EventIcon } from "./event-icon";
import { Route } from "./shipment-card";

/**
 * The latest news across all of a client's requests, newest first. Each entry says which
 * request it is about and opens it.
 */
export function UpdatesFeed({ events }: { events: FeedEvent[] }) {
  return (
    <ol className="-mx-2">
      {events.map((event, index) => (
        <li key={`${event.requestId}-${event.kind}-${event.at.getTime()}-${index}`}>
          <IntentLink
            href={clientRequestPath(event.requestId)}
            className="flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-frost-50"
          >
            <EventIcon event={event} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink-950">{event.title}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
                <span className="font-mono font-medium text-ink-700">{event.reference}</span>
                <Route from={event.originCity} to={event.destinationCity} />
              </span>
            </span>
            <time dateTime={event.at.toISOString()} className="shrink-0 pt-0.5 font-mono text-xs whitespace-nowrap text-ink-500">
              {formatShortDateTimeInIndia(event.at)}
            </time>
          </IntentLink>
        </li>
      ))}
    </ol>
  );
}

/** One request's story on its own page, newest first, on a rail. */
export function Timeline({ events }: { events: TimelineEvent[] }) {
  return (
    <ol className="relative space-y-5">
      {/* The rail the entries hang on, behind their markers. */}
      <span aria-hidden="true" className="absolute top-2 bottom-2 left-[1.125rem] w-px -translate-x-1/2 bg-frost-200" />
      {events.map((event, index) => (
        <li key={`${event.kind}-${event.at.getTime()}-${index}`} className="relative flex items-start gap-3.5">
          <EventIcon event={event} className="ring-4 ring-surface" />
          <div className="min-w-0 flex-1 pt-0.5">
            <p className="text-sm font-medium text-ink-950">{event.title}</p>
            {event.detail ? <p className="mt-0.5 text-sm text-ink-500">{event.detail}</p> : null}
            <time dateTime={event.at.toISOString()} className="mt-1 block font-mono text-xs text-ink-500">
              {formatDateTimeInIndia(event.at)}
            </time>
          </div>
        </li>
      ))}
    </ol>
  );
}
