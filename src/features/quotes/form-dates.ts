import { DELIVERY_BEFORE_PICKUP, dateOrderError, type QuoteFieldErrors } from "./schema";

/**
 * Keeps the delivery date's "before the pickup date" mark in step with the two dates as they
 * are typed, for the quote forms (the website's, the desk's, the portal's). The mark appears
 * the moment the dates disagree and goes the moment they agree again, whichever of the two was
 * changed: without this, fixing the pickup date would leave the delivery date marked until
 * the next attempt to send.
 *
 * Any other problem with the delivery date (a day in the past, say) is left alone: only
 * sending the form again settles those. Returns the very same object when nothing changes, so
 * the result can go straight into React state.
 */
export function syncDateOrderError(
  errors: QuoteFieldErrors,
  dates: { pickupDate: string; deliveryDate: string },
): QuoteFieldErrors {
  const message = dateOrderError(dates.pickupDate, dates.deliveryDate);
  if (message) return errors.deliveryDate === message ? errors : { ...errors, deliveryDate: message };
  if (errors.deliveryDate !== DELIVERY_BEFORE_PICKUP) return errors;
  const rest = { ...errors };
  delete rest.deliveryDate;
  return rest;
}
