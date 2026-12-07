// A load's two dates: when it is picked up and when it is to be delivered. Either, both or
// neither may be known. Dates are "YYYY-MM-DD", which sort as text. Pure, shared by the server,
// the board in the browser and the tests.

export type LoadDates = { pickupDate: string | null; deliveryDate: string | null };

export type LoadDay = { kind: "pickup" | "delivery"; date: string };

/**
 * The first day something happens with a load: the earlier of its dates, or null when it has
 * none. The queue is in this order, and a load is flagged once this day is today or has passed.
 */
export function earliestDate({ pickupDate, deliveryDate }: LoadDates): string | null {
  if (pickupDate === null) return deliveryDate;
  if (deliveryDate === null) return pickupDate;
  return pickupDate <= deliveryDate ? pickupDate : deliveryDate;
}

/** The date shown for a load: its delivery date, or its pickup date when it has no delivery date. */
export function shownDay({ pickupDate, deliveryDate }: LoadDates): LoadDay | null {
  if (deliveryDate !== null) return { kind: "delivery", date: deliveryDate };
  if (pickupDate !== null) return { kind: "pickup", date: pickupDate };
  return null;
}

/** Whether a load's first date is today or already behind us. `today` is the India date. */
export function isDueOrOverdue(dates: LoadDates, today: string): boolean {
  const first = earliestDate(dates);
  return first !== null && first <= today;
}
