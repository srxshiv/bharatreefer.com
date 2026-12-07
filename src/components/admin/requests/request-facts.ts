import { shownDay } from "@/features/fleet/dates";
import { formatIsoDayMonth, toIsoDate } from "@/lib/dates";
import { formatKg, formatLoadSize } from "@/lib/format";

// How a request is worded in the list, on the board and on its own page. Pure, so the
// dedicated cases (no weight, whole trucks) and the two dates are tested in one place.

type Dates = { pickupDate: Date | null; deliveryDate: Date | null };

/**
 * The date a row or card shows, with its name: "delivery 9 Dec", or "pickup 9 Dec" when only
 * the pickup date is known. Null when the request has no dates. The same choice the fleet
 * board makes (`shownDay`), so a load reads the same on both.
 */
export function describeShownDay({ pickupDate, deliveryDate }: Dates): string | null {
  const day = shownDay({
    pickupDate: pickupDate ? toIsoDate(pickupDate) : null,
    deliveryDate: deliveryDate ? toIsoDate(deliveryDate) : null,
  });
  return day ? `${day.kind} ${formatIsoDayMonth(day.date)}` : null;
}

/**
 * The company a request is shown under: its registered client's when it is filed under one
 * (the name the team keeps, whatever was typed on the form), otherwise the one on the request.
 */
export function shownCompany(request: { companyName: string | null; client: { companyName: string } | null }): string | null {
  return request.client?.companyName ?? request.companyName;
}

/**
 * A load's size for a row or card that marks dedicated bookings with the "Dedicated" badge:
 * the weight, or what was written about a dedicated load. Null for a dedicated booking nobody
 * described, where `formatLoadSize` would only repeat the badge ("Dedicated truck").
 */
export function listedLoadSize(load: { quantityKg: number | null; loadDescription: string | null; dedicated: boolean }): string | null {
  if (load.dedicated && !load.loadDescription?.trim()) return null;
  return formatLoadSize(load);
}

/** "1 truck", "3 trucks". */
export function countTrucks(count: number): string {
  return count === 1 ? "1 truck" : `${count} trucks`;
}

type Load = { dedicated: boolean; quantityKg: number | null };

export type TruckProgress = {
  /** Nothing is left to put on a truck. */
  placed: boolean;
  label: string;
};

/**
 * Where a quoted request stands with trucks, for its board card. A weighed request is on
 * trucks once its whole weight is placed. A dedicated booking has no weight to place: it is
 * on trucks as soon as it has one, and says how many.
 */
export function truckProgress(load: Load, placedKg: number, placedTrucks: number): TruckProgress {
  if (load.dedicated) {
    return placedTrucks > 0
      ? { placed: true, label: `${countTrucks(placedTrucks)} allotted` }
      : { placed: false, label: "Needs a truck" };
  }
  // Every weighed request has a weight; should one ever lack it, go by whether it has a truck.
  if (load.quantityKg === null) {
    return placedTrucks > 0 ? { placed: true, label: "On trucks" } : { placed: false, label: "Needs a truck" };
  }
  if (placedKg >= load.quantityKg) return { placed: true, label: "On trucks" };
  return {
    placed: false,
    label: placedKg > 0 ? `${formatKg(load.quantityKg - placedKg)} needs a truck` : "Needs a truck",
  };
}

/** The line beside the "Trucks" heading on a request: how much of it has a truck. */
export function trucksSummary(load: Load, placedKg: number, truckCount: number): string {
  if (load.dedicated) return truckCount > 0 ? `${countTrucks(truckCount)} allotted` : "No truck yet";
  return `${formatKg(placedKg)} of ${formatKg(load.quantityKg ?? 0)} placed`;
}

/** Share of a weighed request that is on trucks, 0 to 100, for its progress bar. */
export function placedPercent(quantityKg: number | null, placedKg: number): number {
  if (!quantityKg || quantityKg <= 0) return 0;
  return Math.max(0, Math.min(100, (placedKg / quantityKg) * 100));
}

/**
 * The button under a quoted request's trucks. Admins place loads; staff ask for a truck and an
 * admin approves.
 *
 * A weighed request with nothing left to place (or, for staff, nothing left to ask for) only
 * has the fleet to look at. A dedicated booking can always take one more truck, so its button
 * never turns into "View in fleet": it reads "Add another truck" once it has one.
 */
export function truckButtonLabel(
  load: Load,
  { isAdmin, placedKg, askedKg, truckCount }: { isAdmin: boolean; placedKg: number; askedKg: number; truckCount: number },
): string {
  if (load.dedicated) {
    if (truckCount === 0) return isAdmin ? "Choose truck" : "Request truck";
    return isAdmin ? "Add another truck" : "Request another truck";
  }
  const quantityKg = load.quantityKg ?? 0;
  if (placedKg >= quantityKg || (!isAdmin && placedKg + askedKg >= quantityKg)) return "View in fleet";
  return isAdmin ? "Choose truck" : "Request truck";
}

/**
 * Everyone an email about a request goes to: every address of its client (the primary first),
 * then the address on the request itself if it is another one. The same list, in the same
 * order, as `quoteRecipients` builds on the server when it sends.
 */
export function emailRecipients(requestEmail: string | null, clientEmails: readonly string[]): string[] {
  const recipients = new Set<string>();
  for (const address of [...clientEmails, ...(requestEmail ? [requestEmail] : [])]) {
    const clean = address.trim().toLowerCase();
    if (clean) recipients.add(clean);
  }
  return [...recipients];
}
