"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { saveQuoteUpdate, type AdminFormState } from "@/features/quotes/admin-actions";
import { dateOrderError } from "@/features/quotes/schema";
import { QUOTE_STATUSES, STATUS_LABELS, statusHint, type QuoteStatusId } from "@/features/quotes/status";
import { FormMessage, PendingButton } from "./form-parts";
import { input, label } from "./ui";

type Saved = {
  status: QuoteStatusId;
  quotedAmount: number | null;
  /** "YYYY-MM-DD", or null when not set. */
  pickupDate: string | null;
  /** "YYYY-MM-DD", or null when not set. */
  deliveryDate: string | null;
  /** A dedicated booking: it has no price, and needs neither a price nor a date to be Quoted. */
  dedicated: boolean;
};

/** The inputs. Remounted whenever the saved values change, so they always start from them. */
function Fields({ status, quotedAmount, pickupDate, deliveryDate, dedicated, startAt }: Saved & { startAt?: QuoteStatusId }) {
  // Generated ids: Next.js keeps recently visited pages mounted, so two quotes can be in
  // the document at once and fixed ids would collide.
  const id = useId();
  const [selected, setSelected] = useState(startAt ?? status);
  // Quoted means booked: it needs the price and one of the two dates, so they are asked for.
  // A dedicated booking is booked as it is.
  const booking = selected === "QUOTED" && !dedicated;

  return (
    <>
      <div>
        <label htmlFor={`${id}-status`} className={label}>
          Status
        </label>
        <select
          id={`${id}-status`}
          name="status"
          defaultValue={startAt ?? status}
          onChange={(event) => setSelected(event.target.value as QuoteStatusId)}
          aria-describedby={`${id}-status-hint`}
          className={`${input} mt-2`}
        >
          {QUOTE_STATUSES.map((option) => (
            <option key={option} value={option}>
              {STATUS_LABELS[option]}
            </option>
          ))}
        </select>
        <p id={`${id}-status-hint`} className="mt-1.5 text-sm text-ink-500">
          {statusHint(selected, dedicated)}
        </p>
      </div>

      {dedicated ? (
        // No price field at all: left out of the form, the save keeps whatever is stored.
        <div className="rounded-lg border border-frost-200 bg-frost-50 px-3 py-2.5">
          <p className="text-sm font-medium text-ink-900">No price on a dedicated booking</p>
          <p className="mt-0.5 text-sm text-ink-500">The client books a whole truck, so there is no quote to enter or send.</p>
        </div>
      ) : (
        <div>
          <label htmlFor={`${id}-amount`} className={label}>
            Quoted amount
          </label>
          <div className="relative mt-2">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center font-mono text-ink-500">
              ₹
            </span>
            <input
              id={`${id}-amount`}
              name="quotedAmount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={quotedAmount ?? ""}
              // Opened to quote it: the price is what is needed first.
              autoFocus={startAt === "QUOTED" && quotedAmount === null}
              // A request that was prefetched arrives with its side panel, before the panel is
              // on show, when `autoFocus` cannot work: the panel looks for this mark instead.
              data-autofocus={startAt === "QUOTED" && quotedAmount === null ? "" : undefined}
              placeholder="Not quoted yet"
              maxLength={12}
              aria-describedby={`${id}-amount-hint`}
              className={`${input} pl-8 font-mono`}
            />
          </div>
          <p id={`${id}-amount-hint`} className="mt-1.5 text-sm text-ink-500">
            {booking ? "Whole rupees. Needed for Quoted." : "Whole rupees. Leave empty to clear."}
          </p>
        </div>
      )}

      <div>
        <label htmlFor={`${id}-pickup`} className={label}>
          Pickup date
        </label>
        <input
          id={`${id}-pickup`}
          name="pickupDate"
          type="date"
          defaultValue={pickupDate ?? ""}
          aria-describedby={`${id}-pickup-hint`}
          className={`${input} mt-2 font-mono`}
        />
        <p id={`${id}-pickup-hint`} className="mt-1.5 text-sm text-ink-500">
          {booking
            ? "Quoted needs this or the delivery date. The customer is told the truck the day before the earlier one."
            : "The day the customer wants it loaded, if known."}
        </p>
      </div>

      <div>
        <label htmlFor={`${id}-delivery`} className={label}>
          Delivery date
        </label>
        <input
          id={`${id}-delivery`}
          name="deliveryDate"
          type="date"
          defaultValue={deliveryDate ?? ""}
          aria-describedby={`${id}-delivery-hint`}
          className={`${input} mt-2 font-mono`}
        />
        <p id={`${id}-delivery-hint`} className="mt-1.5 text-sm text-ink-500">
          {booking
            ? "The day it has to arrive. Not before the pickup date."
            : "The day it has to arrive, if known. Not before the pickup date."}
        </p>
      </div>
    </>
  );
}

/**
 * Status, quoted amount, pickup date and delivery date. `startAt` opens it at another stage,
 * unsaved: the list sends a request here at Quoted when it still needs its quote or a date.
 * A dedicated booking has no price, so its form has no price field.
 */
export function QuoteUpdateForm({
  id,
  status,
  quotedAmount,
  pickupDate,
  deliveryDate,
  dedicated,
  startAt,
}: Saved & { id: string; startAt?: QuoteStatusId }) {
  const [state, setState] = useState<AdminFormState>({});
  const [pending, startTransition] = useTransition();

  // Submitted by hand instead of through the form's `action`: React resets a form after
  // its action runs, which would put the status picker back on the old value.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    // Delivery cannot come before pickup. Caught here so the answer is instant and the field
    // is at hand; the save checks it again. Like the save, only when a date was changed, so a
    // request can always change stage with the dates it has.
    const pickup = String(formData.get("pickupDate") ?? "");
    const delivery = String(formData.get("deliveryDate") ?? "");
    const datesChanged = pickup !== (pickupDate ?? "") || delivery !== (deliveryDate ?? "");
    const outOfOrder = datesChanged ? dateOrderError(pickup, delivery) : null;
    if (outOfOrder) {
      setState({ error: `${outOfOrder}.` });
      const field = form.elements.namedItem("deliveryDate");
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    startTransition(async () => {
      try {
        setState(await saveQuoteUpdate(id, formData));
      } catch {
        setState({ error: "Could not save. Check your connection and try again." });
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Fields
        key={`${status}:${quotedAmount}:${pickupDate}:${deliveryDate}:${startAt}`}
        status={status}
        quotedAmount={quotedAmount}
        pickupDate={pickupDate}
        deliveryDate={deliveryDate}
        dedicated={dedicated}
        startAt={startAt}
      />
      <FormMessage state={state} />
      <PendingButton pending={pending} pendingLabel="Saving" className="w-full">
        Save changes
      </PendingButton>
    </form>
  );
}
