import { formatIsoDate, formatIsoDayMonth } from "@/lib/dates";

// Small wording helpers the portal's pages share.

type Dates = { pickupDate: string | null; deliveryDate: string | null };

/**
 * A request's dates in one line: "Pickup 9 Dec · Delivery 11 Dec", just the one it has, or
 * null when it has neither. `withYear` writes "9 Dec 2026", for lists that reach back in time.
 */
export function describeDates({ pickupDate, deliveryDate }: Dates, withYear = false): string | null {
  const format = withYear ? formatIsoDate : formatIsoDayMonth;
  const parts = [
    ...(pickupDate ? [`Pickup ${format(pickupDate)}`] : []),
    ...(deliveryDate ? [`Delivery ${format(deliveryDate)}`] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** "1 request", "3 requests" */
export function countOf(count: number, one: string, many = `${one}s`): string {
  return `${new Intl.NumberFormat("en-IN").format(count)} ${count === 1 ? one : many}`;
}
