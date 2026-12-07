import { IntentLink } from "@/components/admin/intent-link";
import { BAND_STYLES } from "@/components/band-styles";
import type { MaterialId, TemperatureBandInfo } from "@/config/materials";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { portalQuery } from "@/features/portal/filters";
import { CLIENT_STATUS_LABELS, PORTAL_STATUSES, type PortalStatus } from "@/features/portal/status";
import { niceCeiling, type MonthVolume, type StatusCounts } from "@/features/portal/summary";
import { cn } from "@/lib/cn";
import { countOf } from "./format";

// The overview's two charts, drawn with plain elements and the site's own colour tokens, so
// they follow the light and dark themes with everything else. Each one is a picture with a
// sentence that says what it shows, and its numbers are also on the page as text: on the
// columns and in a table for the months, in the list for the statuses.

/**
 * Bottom to top in a column. Frozen blue and chilled cyan are close to each other, most of
 * all in the dark theme, so the saffron of ambient goes between them.
 */
const STACK_ORDER: readonly MaterialId[] = ["FROZEN", "AMBIENT", "CHILLED"];

const tooltipRow = "flex items-center justify-between gap-4";

/** Requests per month for the last six months, each column split by temperature band. */
export function MonthlyChart({
  months,
  bands,
  className,
}: {
  months: MonthVolume[];
  bands: Record<MaterialId, TemperatureBandInfo>;
  className?: string;
}) {
  const total = months.reduce((sum, month) => sum + month.total, 0);
  const top = niceCeiling(Math.max(0, ...months.map((month) => month.total)));
  const ticks = top % 2 === 0 ? [top, top / 2, 0] : [top, 0];
  const perBand = STACK_ORDER.map((id) => ({
    id,
    label: bands[id].label,
    count: months.reduce((sum, month) => sum + month.counts[id], 0),
  }));
  const period = `${months[0]?.name ?? ""} to ${months[months.length - 1]?.name ?? ""}`;
  const summary =
    total === 0
      ? `No requests from ${period}.`
      : `${countOf(total, "request")} from ${period}: ${months.map((month) => `${month.label} ${month.total}`).join(", ")}. By temperature: ${perBand
          .map((band) => `${band.label} ${band.count}`)
          .join(", ")}.`;

  return (
    <figure className={className}>
      <div role="img" aria-label={summary} className="flex gap-3">
        {/* The count axis: tidy whole numbers, as quiet as the grid they label. */}
        <div aria-hidden="true" className="relative mt-6 mb-7 w-5 shrink-0 font-mono text-[0.6875rem] text-ink-400">
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(tick / top) * 100}%` }}>
              {tick}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative mt-6 h-40">
            {ticks.map((tick) => (
              <span
                key={tick}
                aria-hidden="true"
                className={cn("absolute inset-x-0 border-t", tick === 0 ? "border-frost-300" : "border-frost-200")}
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
            <div className="absolute inset-0 grid grid-cols-6">
              {months.map((month, index) => (
                <div key={month.key} className="group/column relative flex items-end justify-center">
                  {month.total > 0 ? (
                    <div
                      className="relative flex w-5 flex-col-reverse gap-0.5 sm:w-6"
                      style={{ height: `${(month.total / top) * 100}%` }}
                    >
                      {STACK_ORDER.filter((id) => month.counts[id] > 0).map((id, position, shown) => (
                        <span
                          key={id}
                          className={cn(
                            "min-h-1 w-full transition-opacity group-hover/column:opacity-85",
                            BAND_STYLES[id].fill,
                            // Rounded where the column ends, square where it stands on the baseline.
                            position === shown.length - 1 && "rounded-t",
                          )}
                          style={{ flexGrow: month.counts[id], flexBasis: 0 }}
                        />
                      ))}
                      <span className="absolute inset-x-0 -top-5 text-center font-mono text-xs font-medium text-ink-700">
                        {month.total}
                      </span>
                    </div>
                  ) : null}

                  {/* What the column holds, on hover. The same numbers are in the table below. */}
                  {month.total > 0 ? (
                    <div
                      className={cn(
                        "pointer-events-none invisible absolute bottom-full z-20 mb-1 w-40 rounded-lg border border-frost-200 bg-surface p-3 text-xs opacity-0 shadow-lg transition-opacity group-hover/column:visible group-hover/column:opacity-100",
                        index === 0 ? "left-0" : index === months.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2",
                      )}
                    >
                      <p className="font-medium text-ink-500">{month.name}</p>
                      <p className={cn(tooltipRow, "mt-1 text-sm font-semibold text-ink-950")}>
                        {countOf(month.total, "request")}
                      </p>
                      {STACK_ORDER.filter((id) => month.counts[id] > 0).map((id) => (
                        <p key={id} className={cn(tooltipRow, "mt-1 text-ink-700")}>
                          <span className="inline-flex items-center gap-1.5">
                            <span className={cn("h-0.5 w-3 rounded-full", BAND_STYLES[id].fill)} />
                            {bands[id].label}
                          </span>
                          <span className="font-mono font-semibold text-ink-950">{month.counts[id]}</span>
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          <div aria-hidden="true" className="mt-2 grid h-5 grid-cols-6 text-center text-xs text-ink-500">
            {months.map((month) => (
              <span key={month.key}>{month.label}</span>
            ))}
          </div>
        </div>
      </div>

      <figcaption className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-frost-200 pt-4 text-sm text-ink-700">
        {perBand.map((band) => (
          <span key={band.id} className="inline-flex items-center gap-2">
            <span aria-hidden="true" className={cn("size-2.5 rounded-[3px]", BAND_STYLES[band.id].fill)} />
            {band.label}
            <span className="font-mono text-ink-500">{band.count}</span>
          </span>
        ))}
      </figcaption>

      <details className="group/table mt-3 text-sm">
          <summary className="w-fit cursor-pointer rounded-sm font-medium text-ice-700 underline-offset-4 hover:underline">
            <span className="group-open/table:hidden">Show as a table</span>
            <span className="hidden group-open/table:inline">Hide the table</span>
          </summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-72 border-collapse text-left text-sm">
              <caption className="sr-only">Requests per month by temperature</caption>
              <thead>
                <tr className="border-b border-frost-200 text-xs text-ink-500">
                  <th scope="col" className="py-1.5 pr-4 font-medium">
                    Month
                  </th>
                  {perBand.map((band) => (
                    <th key={band.id} scope="col" className="px-2 py-1.5 text-right font-medium">
                      {band.label}
                    </th>
                  ))}
                  <th scope="col" className="py-1.5 pl-2 text-right font-medium">
                    All
                  </th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {months.map((month) => (
                  <tr key={month.key} className="border-b border-frost-100 last:border-0">
                    <th scope="row" className="py-1.5 pr-4 font-sans font-normal whitespace-nowrap text-ink-900">
                      {month.name}
                    </th>
                    {perBand.map((band) => (
                      <td key={band.id} className="px-2 py-1.5 text-right text-ink-700">
                        {month.counts[band.id]}
                      </td>
                    ))}
                    <td className="py-1.5 pl-2 text-right font-semibold text-ink-950">{month.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      </details>
    </figure>
  );
}

/**
 * One colour per status, far enough apart to tell neighbours in the bar apart in both themes.
 * The names and numbers beside them carry the meaning; the colour only ties a row to its part.
 */
const STATUS_FILLS: Record<PortalStatus, string> = {
  NEW: "bg-saffron-500",
  CONTACTED: "bg-ice-400",
  QUOTED: "bg-success",
  COMPLETED: "bg-ink-950",
  LOST: "bg-ink-300",
};

/** Where the client's requests stand: one thin bar split by status, over the list that gives each number. */
export function StatusChart({ counts, className }: { counts: StatusCounts; className?: string }) {
  const total = PORTAL_STATUSES.reduce((sum, status) => sum + counts[status], 0);
  const shares = PORTAL_STATUSES.map((status) => ({
    status,
    label: CLIENT_STATUS_LABELS[status],
    count: counts[status],
    percent: total > 0 ? Math.round((counts[status] / total) * 100) : 0,
  }));
  const summary =
    total === 0
      ? "No requests yet."
      : `${countOf(total, "request")}: ${shares.map((share) => `${share.label} ${share.count}`).join(", ")}.`;

  return (
    <div className={className}>
      <div role="img" aria-label={summary} className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        {total === 0 ? (
          <span className="flex-1 rounded-full bg-frost-200" />
        ) : (
          shares
            .filter((share) => share.count > 0)
            .map((share) => (
              <span
                key={share.status}
                className={cn("min-w-1 rounded-full", STATUS_FILLS[share.status])}
                style={{ flexGrow: share.count, flexBasis: 0 }}
              />
            ))
        )}
      </div>

      <ul className="mt-4 divide-y divide-frost-100">
        {shares.map((share) => (
          <li key={share.status}>
            <IntentLink
              href={`${CLIENT_HOME}/requests${portalQuery({ status: share.status, q: "", page: 1 })}`}
              className="group/row -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm transition-colors hover:bg-frost-50"
            >
              <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", STATUS_FILLS[share.status])} />
              <span className="min-w-0 flex-1 truncate text-ink-900 group-hover/row:text-ink-950">{share.label}</span>
              <span className="w-10 text-right font-mono text-xs text-ink-500">{total > 0 ? `${share.percent}%` : ""}</span>
              <span className="w-8 text-right font-mono font-semibold text-ink-950">{share.count}</span>
              <span className="sr-only">
                {share.count === 1 ? "request" : "requests"}, show them
              </span>
            </IntentLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
