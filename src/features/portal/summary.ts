import { MATERIAL_IDS, type MaterialId } from "@/config/materials";
import { PORTAL_STATUSES, type PortalStatus } from "./status";

// The numbers behind the overview's charts and tiles. Plain functions over plain data, shared
// by the server and the tests. Months and hours are India's: its clock is UTC+5:30 all year.

const INDIA_OFFSET_MS = (5 * 60 + 30) * 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** How many months the requests chart covers, the current one included. */
export const CHART_MONTHS = 6;

/** One month of the requests chart. */
export type MonthVolume = {
  /** "2026-12" */
  key: string;
  /** "Dec" */
  label: string;
  /** "December 2026" */
  name: string;
  counts: Record<MaterialId, number>;
  total: number;
};

/** The month a moment falls in, in India: "2026-12". */
function monthKeyInIndia(date: Date): string {
  const shifted = new Date(date.getTime() + INDIA_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The last `months` months up to the one `today` ("YYYY-MM-DD") is in, oldest first, as [year, month 0-11]. */
function lastMonths(today: string, months: number): Array<[number, number]> {
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - (months - 1 - index), 1));
    return [date.getUTCFullYear(), date.getUTCMonth()];
  });
}

/**
 * The first day the chart covers, "YYYY-MM-01": the start of the month `months - 1` months
 * before the one `today` is in. Requests are read from this day on.
 */
export function chartStart(today: string, months = CHART_MONTHS): string {
  const [year, month] = lastMonths(today, months)[0];
  return `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

/**
 * Requests per month for the last `months` months, split by temperature band. Every month is
 * there, empty ones too, so the chart keeps its shape. `today` is the India date.
 */
export function monthlyVolumes(
  requests: ReadonlyArray<{ createdAt: Date; material: MaterialId }>,
  today: string,
  months = CHART_MONTHS,
): MonthVolume[] {
  const volumes = lastMonths(today, months).map(([year, month]): MonthVolume => ({
    key: `${year}-${String(month + 1).padStart(2, "0")}`,
    label: MONTHS[month],
    name: `${MONTH_NAMES[month]} ${year}`,
    counts: { FROZEN: 0, CHILLED: 0, AMBIENT: 0 },
    total: 0,
  }));
  const byKey = new Map(volumes.map((volume) => [volume.key, volume]));
  for (const request of requests) {
    const volume = byKey.get(monthKeyInIndia(request.createdAt));
    if (!volume || !MATERIAL_IDS.includes(request.material)) continue;
    volume.counts[request.material] += 1;
    volume.total += 1;
  }
  return volumes;
}

/** A tidy top for a count axis: the next of 1, 2, 4, 5, 10, 20, 40, 50, 100… at or above `max`. */
export function niceCeiling(max: number): number {
  if (max <= 1) return 1;
  for (let scale = 1; ; scale *= 10) {
    for (const step of [1, 2, 4, 5]) {
      if (step * scale >= max) return step * scale;
    }
  }
}

export type StatusCounts = Record<PortalStatus, number>;

/** How many requests are in each status, from the database's grouped counts. Spam is left out. */
export function statusCounts(groups: ReadonlyArray<{ status: string; count: number }>): StatusCounts {
  const counts: StatusCounts = { NEW: 0, CONTACTED: 0, QUOTED: 0, COMPLETED: 0, LOST: 0 };
  for (const group of groups) {
    if ((PORTAL_STATUSES as readonly string[]).includes(group.status)) counts[group.status as PortalStatus] += group.count;
  }
  return counts;
}

/** The four figures at the top of the overview. */
export type OverviewTotals = {
  /** Everything still under way: awaiting a quote, or booked. */
  active: number;
  /** Received or in review. */
  awaitingQuote: number;
  booked: number;
  delivered: number;
  /** Every request the client has, closed ones included. */
  all: number;
};

export function overviewTotals(counts: StatusCounts): OverviewTotals {
  const awaitingQuote = counts.NEW + counts.CONTACTED;
  return {
    active: awaitingQuote + counts.QUOTED,
    awaitingQuote,
    booked: counts.QUOTED,
    delivered: counts.COMPLETED,
    all: awaitingQuote + counts.QUOTED + counts.COMPLETED + counts.LOST,
  };
}

/** "Good morning", "Good afternoon" or "Good evening", by the clock in India. */
export function greeting(now: Date): string {
  const hour = new Date(now.getTime() + INDIA_OFFSET_MS).getUTCHours();
  if (hour >= 4 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}
