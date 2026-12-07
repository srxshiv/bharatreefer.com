"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Building2, CircleAlert, CircleCheck, Ellipsis, Send, Tag, Truck, UserRound } from "lucide-react";
import { BAND_STYLES } from "@/components/band-styles";
import type { MaterialId } from "@/config/materials";
import type { BoardStage, InboxRow, StatusCounts, StatusValues } from "@/features/quotes/admin";
import { moveQuoteStage } from "@/features/quotes/admin-actions";
import { dateOrderError } from "@/features/quotes/schema";
import { QUOTE_STATUSES, STATUS_LABELS, missingForQuoted, type QuoteStatusId } from "@/features/quotes/status";
import { cn } from "@/lib/cn";
import { formatIsoDayMonth, isIsoDate, toIsoDate } from "@/lib/dates";
import { formatInr, formatInrShort } from "@/lib/format";
import { IntentLink } from "../intent-link";
import { DedicatedBadge } from "../status-badge";
import { describeCreator, describeReferrer } from "./creator";
import { describeShownDay, listedLoadSize, shownCompany, truckProgress } from "./request-facts";
import { STAGE_ACCENT } from "./stage-styles";

type Columns = Record<BoardStage, InboxRow[]>;
type BoardState = { columns: Columns; counts: StatusCounts; values: StatusValues };
/** `deliveryDate` is "YYYY-MM-DD"; left out, the card keeps the date it has. */
type Move = { id: string; to: QuoteStatusId; quotedAmount?: number; deliveryDate?: string };
type Toast = { id: number; ok: boolean; text: string };

const DRAG_TYPE = "application/x-bharat-request";


/** The step each stage usually takes next. */
const NEXT: Record<BoardStage, { to: QuoteStatusId; label: string }> = {
  NEW: { to: "CONTACTED", label: "Mark contacted" },
  CONTACTED: { to: "QUOTED", label: "Send quote" },
  QUOTED: { to: "COMPLETED", label: "Delivered" },
};

/** A dedicated booking has no quote to send: from Contacted it is simply booked again. */
const BOOK_DEDICATED = { to: "QUOTED", label: "Mark booked" } as const;

function isBoardStage(status: QuoteStatusId, stages: readonly BoardStage[]): status is BoardStage {
  return (stages as readonly string[]).includes(status);
}

function applyMove(stages: readonly BoardStage[]) {
  return (state: BoardState, move: Move): BoardState => {
    const from = stages.find((stage) => state.columns[stage].some((row) => row.id === move.id));
    if (!from) return state;
    const row = state.columns[from].find((item) => item.id === move.id)!;
    const moved: InboxRow = {
      ...row,
      status: move.to,
      quotedAmount: move.quotedAmount === undefined ? row.quotedAmount : move.quotedAmount,
      deliveryDate: move.deliveryDate === undefined ? row.deliveryDate : new Date(`${move.deliveryDate}T00:00:00Z`),
    };
    const columns = { ...state.columns, [from]: state.columns[from].filter((item) => item.id !== move.id) };
    if (isBoardStage(move.to, stages)) {
      columns[move.to] = from === move.to ? state.columns[from].map((item) => (item.id === move.id ? moved : item)) : [moved, ...columns[move.to]];
    }
    const counts = { ...state.counts, [from]: state.counts[from] - 1, [move.to]: state.counts[move.to] + 1 };
    const values = {
      ...state.values,
      [from]: state.values[from] - (row.quotedAmount ?? 0),
      [move.to]: state.values[move.to] + (moved.quotedAmount ?? 0),
    };
    return { columns, counts, values };
  };
}

function age(createdAt: Date, now: number): string {
  const minutes = Math.max(0, Math.round((now - createdAt.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

/** Whole rupees from what was typed, or null. Accepts "48,500", "₹ 48500". */
function parseRupees(text: string): number | null {
  const digits = text.replace(/[₹,\s]/g, "");
  if (!/^\d{1,8}$/.test(digits)) return null;
  const value = Number(digits);
  return value >= 1 && value <= 10_000_000 ? value : null;
}

export function PipelineBoard({
  stages,
  columns,
  counts,
  values,
  placedKg,
  placedTrucks,
  bandLabels,
  now,
  listHref,
}: {
  stages: readonly BoardStage[];
  columns: Columns;
  counts: StatusCounts;
  values: StatusValues;
  /** Kilograms on trucks, for each quoted request that has any. */
  placedKg: Record<string, number>;
  /** Trucks allotted, for each quoted request that has any: what counts for a dedicated booking. */
  placedTrucks: Record<string, number>;
  bandLabels: Record<MaterialId, string>;
  /** Server time, so ages match between server and browser. */
  now: number;
  /** The list view for a stage, with the current filters. */
  listHref: Record<BoardStage, string>;
}) {
  const [state, addMove] = useOptimistic({ columns, counts, values }, applyMove(stages));
  const [, startTransition] = useTransition();
  /** The card asking for the quote (price and delivery date) before it moves, and where it is going. */
  const [askPrice, setAskPrice] = useState<{ id: string; to: QuoteStatusId } | null>(null);
  const [dropTarget, setDropTarget] = useState<BoardStage | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const toastCount = useRef(0);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.ok ? 3000 : 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  function move(row: InboxRow, to: QuoteStatusId, quotedAmount?: number, deliveryDate?: string) {
    setAskPrice(null);
    startTransition(async () => {
      addMove({ id: row.id, to, quotedAmount, deliveryDate });
      let ok = false;
      let text: string;
      try {
        // The pickup date is not asked for on the board: left out, the saved one stays.
        const result = await moveQuoteStage(row.id, to, quotedAmount, undefined, deliveryDate);
        ok = Boolean(result.success);
        text = result.error ?? (to === row.status ? `${row.reference} saved.` : `${row.reference} moved to ${STATUS_LABELS[to]}.`);
      } catch {
        text = "Could not save. Check your connection and try again.";
      }
      toastCount.current += 1;
      setToast({ id: toastCount.current, ok, text });
    });
  }

  /**
   * Quoted means booked: it needs the price and a pickup or delivery date, asked for in the
   * card first. A dedicated booking needs neither, so it is never asked and just moves.
   */
  function request(row: InboxRow, to: QuoteStatusId) {
    if (to === "QUOTED" && missingForQuoted(row).length > 0) setAskPrice({ id: row.id, to });
    else move(row, to);
  }

  function onDrop(event: DragEvent, stage: BoardStage) {
    event.preventDefault();
    setDropTarget(null);
    const id = event.dataTransfer.getData(DRAG_TYPE);
    const row = stages.flatMap((item) => state.columns[item]).find((item) => item.id === id);
    if (row && row.status !== stage) request(row, stage);
  }

  return (
    <>
      <div className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-3 sm:mx-0 sm:scroll-px-0 sm:px-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:pb-0">
        {stages.map((stage) => {
          const rows = state.columns[stage];
          const hidden = state.counts[stage] - rows.length;
          return (
            <section
              key={stage}
              id={`stage-${stage.toLowerCase()}`}
              aria-label={STATUS_LABELS[stage]}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTarget(stage);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
              }}
              onDrop={(event) => onDrop(event, stage)}
              className={cn(
                "flex w-[85vw] max-w-sm shrink-0 scroll-mt-24 snap-start flex-col rounded-2xl bg-frost-100/70 p-2 transition-colors sm:w-80 lg:w-auto lg:max-w-none",
                dropTarget === stage && "bg-ice-100 ring-2 ring-ice-400",
              )}
            >
              <header className="flex items-center justify-between gap-2 px-2 pt-1.5 pb-2.5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-950">
                  <span aria-hidden="true" className={cn("size-2 rounded-full", STAGE_ACCENT[stage])} />
                  {STATUS_LABELS[stage]}
                  <span className="rounded-md bg-surface px-1.5 font-mono text-xs font-medium text-ink-500">{state.counts[stage]}</span>
                </h2>
                {state.values[stage] > 0 ? (
                  <span className="font-mono text-xs text-ink-500">{formatInrShort(state.values[stage])}</span>
                ) : null}
              </header>

              <ul className="flex min-h-24 flex-col gap-2 lg:max-h-[calc(100dvh-19rem)] lg:overflow-y-auto lg:overscroll-contain">
                {rows.length === 0 ? (
                  <li className="rounded-xl border border-dashed border-frost-300 px-3 py-6 text-center text-xs text-ink-500">
                    Nothing here
                  </li>
                ) : (
                  rows.map((row) => (
                    <Card
                      key={row.id}
                      row={row}
                      stage={stage}
                      bandLabel={bandLabels[row.material]}
                      placedKg={placedKg[row.id] ?? 0}
                      placedTrucks={placedTrucks[row.id] ?? 0}
                      now={now}
                      askingPrice={askPrice?.id === row.id}
                      onRequest={(to) => request(row, to)}
                      onQuote={(amount, deliveryDate) => move(row, askPrice?.id === row.id ? askPrice.to : row.status, amount, deliveryDate)}
                      onCancelPrice={() => setAskPrice(null)}
                    />
                  ))
                )}
              </ul>
              {hidden > 0 ? (
                <Link
                  href={listHref[stage]}
                  className="mt-2 inline-flex h-9 items-center justify-center gap-1 rounded-lg text-xs font-semibold text-ice-700 hover:bg-surface"
                >
                  {hidden} more in the list
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              ) : null}
            </section>
          );
        })}
      </div>

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
        {toast ? (
          <p
            key={toast.id}
            role={toast.ok ? "status" : "alert"}
            className={cn(
              "pointer-events-auto flex max-w-md items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-xl transition duration-300 starting:translate-y-2 starting:opacity-0",
              toast.ok ? "bg-navy-950 ring-1 ring-white/10" : "bg-danger",
            )}
          >
            {toast.ok ? (
              <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-leaf-50" />
            ) : (
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            )}
            {toast.text}
          </p>
        ) : null}
      </div>
    </>
  );
}

function Card({
  row,
  stage,
  bandLabel,
  placedKg,
  placedTrucks,
  now,
  askingPrice,
  onRequest,
  onQuote,
  onCancelPrice,
}: {
  row: InboxRow;
  stage: BoardStage;
  bandLabel: string;
  placedKg: number;
  placedTrucks: number;
  now: number;
  askingPrice: boolean;
  onRequest: (to: QuoteStatusId) => void;
  /** `deliveryDate` is left out when the form's date was left empty: the request keeps its dates. */
  onQuote: (amount: number, deliveryDate?: string) => void;
  onCancelPrice: () => void;
}) {
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const pending = row.status !== stage;
  const next = row.dedicated && stage === "CONTACTED" ? BOOK_DEDICATED : NEXT[stage];
  // A quoted request missing its price or a date (from before they were needed) asks in place.
  // A dedicated booking misses nothing, so it never shows the price prompt.
  const needsPrice = askingPrice || (stage === "QUOTED" && missingForQuoted(row).length > 0 && !pending);
  const company = shownCompany(row);
  // The band, the load's size and the delivery date (or the pickup date when only that is known).
  const facts = [bandLabel, listedLoadSize(row), describeShownDay(row)].filter(Boolean).join(" · ");
  const trucks = truckProgress(row, placedKg, placedTrucks);

  return (
    <li
      draggable={!needsPrice}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, row.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "group relative rounded-xl border border-frost-200 bg-surface p-3.5 shadow-[0_1px_0_rgb(0_0_0/0.03)] transition-[box-shadow,border-color,opacity] duration-200 starting:opacity-0 hover:border-ink-300 hover:shadow-md",
        row.status === "NEW" && "shadow-[inset_3px_0_0_var(--color-ice-500)]",
        pending && "opacity-60",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <IntentLink
          href={`/desk/quotes/${row.id}`}
          className="font-mono text-sm font-semibold text-ink-950 after:absolute after:inset-0 after:rounded-xl hover:text-ice-700"
        >
          {row.reference}
        </IntentLink>
        <span className="text-xs text-ink-500" title="Received">
          {age(row.createdAt, now)}
        </span>
      </div>
      <p className="mt-1 truncate text-sm font-medium text-ink-950">
        {row.contactName}
        {company ? (
          <span className="font-normal text-ink-500" title={row.client ? "Registered client" : undefined}>
            {" · "}
            {/* A registered client's own company name, marked so it stands apart from one typed on a form. */}
            {row.client ? <Building2 aria-hidden="true" className="mr-1 inline size-3 -translate-y-px text-ice-600" /> : null}
            {company}
            {row.client ? <span className="sr-only">, a registered client</span> : null}
          </span>
        ) : null}
      </p>
      <p className="mt-0.5 truncate text-sm text-ink-700">
        {row.originCity}
        <ArrowRight aria-label="to" className="mx-1 inline size-3.5 text-ink-400" />
        {row.destinationCity}
      </p>
      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-500">
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", BAND_STYLES[row.material].fill)} />
        <span className="truncate">{facts}</span>
        {row.dedicated ? <DedicatedBadge /> : null}
      </p>
      {row.referrer ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-500">
          <Tag aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">Brought by {describeReferrer(row.referrer)}</span>
        </p>
      ) : row.createdBy ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-500">
          <UserRound aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">Entered by {describeCreator(row.createdBy)}</span>
        </p>
      ) : row.viaPortal ? (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-500">
          <Send aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">Sent from the client portal</span>
        </p>
      ) : null}

      {row.quotedAmount !== null && !askingPrice ? (
        <p className="mt-2 font-mono text-base font-semibold text-ink-950">{formatInr(row.quotedAmount)}</p>
      ) : null}

      {stage === "QUOTED" && !pending ? (
        <Link
          href={`/desk/fleet?order=${row.id}`}
          className={cn(
            "relative z-10 mt-2 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-semibold",
            trucks.placed ? "bg-success-soft text-success" : "bg-saffron-50 text-saffron-600 hover:bg-saffron-50/70",
          )}
        >
          <Truck aria-hidden="true" className="size-3.5" />
          {trucks.label}
        </Link>
      ) : null}

      {needsPrice ? (
        <QuoteForm
          initialAmount={row.quotedAmount}
          initialDelivery={row.deliveryDate ? toIsoDate(row.deliveryDate) : ""}
          pickupDate={row.pickupDate ? toIsoDate(row.pickupDate) : null}
          label={stage === "QUOTED" ? "Save" : "Send quote"}
          onSubmit={onQuote}
          onCancel={askingPrice ? onCancelPrice : undefined}
        />
      ) : (
        <div className="relative z-10 mt-3 flex items-center gap-1.5">
          <button
            type="button"
            disabled={pending}
            onClick={() => onRequest(next.to)}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-frost-300 bg-surface text-xs font-semibold text-ink-950 transition-colors hover:border-navy-900 hover:bg-navy-900 hover:text-white disabled:opacity-50"
          >
            {next.label}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </button>
          <button
            type="button"
            popoverTarget={menuId}
            disabled={pending}
            onClick={(event) => {
              // Place the menu under the button: popovers open in the top layer, outside the column.
              const rect = event.currentTarget.getBoundingClientRect();
              const element = menu.current;
              if (!element) return;
              // Below the button, or above it when the window has no room underneath.
              const height = 36 * (QUOTE_STATUSES.length - 1) + 40;
              const below = rect.bottom + 4;
              element.style.top = `${below + height > window.innerHeight ? Math.max(8, rect.top - height - 4) : below}px`;
              element.style.left = `${Math.max(8, rect.right - 192)}px`;
            }}
            className="inline-flex size-8 items-center justify-center rounded-lg border border-frost-300 bg-surface text-ink-500 transition-colors hover:border-ink-400 hover:text-ink-950 disabled:opacity-50"
          >
            <Ellipsis aria-hidden="true" className="size-4" />
            <span className="sr-only">More moves for {row.reference}</span>
          </button>
          <div
            ref={menu}
            id={menuId}
            popover="auto"
            className="fixed m-0 w-48 rounded-xl border border-frost-200 bg-surface p-1 text-sm shadow-xl"
          >
            <p className="px-2.5 pt-1.5 pb-1 text-xs text-ink-500">Move to</p>
            {QUOTE_STATUSES.filter((status) => status !== row.status).map((status) => (
              <button
                key={status}
                type="button"
                popoverTarget={menuId}
                popoverTargetAction="hide"
                onClick={() => onRequest(status)}
                className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-ink-900 hover:bg-frost-100"
              >
                <span aria-hidden="true" className={cn("size-2 rounded-full", STAGE_ACCENT[status])} />
                {STATUS_LABELS[status]}
              </button>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * The quote in place on a card: the price and the delivery date. Quoted needs the price and
 * one of the two dates, so the delivery date may be left empty only when the request already
 * has a pickup date (from the website's form, or the request's own page).
 */
function QuoteForm({
  initialAmount,
  initialDelivery,
  pickupDate,
  label,
  onSubmit,
  onCancel,
}: {
  initialAmount: number | null;
  /** "YYYY-MM-DD", or "". */
  initialDelivery: string;
  /** The pickup date the request already has, "YYYY-MM-DD", or null. */
  pickupDate: string | null;
  label: string;
  onSubmit: (amount: number, deliveryDate?: string) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const [error, setError] = useState<"price" | "date" | "order" | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = parseRupees(String(data.get("amount") ?? ""));
    const delivery = String(data.get("deliveryDate") ?? "");
    if (amount === null) return setError("price");
    if (delivery === "" ? pickupDate === null : !isIsoDate(delivery)) return setError("date");
    if (dateOrderError(pickupDate, delivery)) return setError("order");
    onSubmit(amount, delivery === "" ? undefined : delivery);
  }

  const field = (invalid: boolean) =>
    cn(
      "h-9 w-full rounded-lg border bg-surface font-mono text-sm text-ink-950 focus:ring-2 focus:ring-ice-400/50 focus:outline-none",
      invalid ? "border-danger" : "border-frost-300 focus:border-ink-900",
    );
  const dateInvalid = error === "date" || error === "order";

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onCancel) onCancel();
      }}
      className="relative z-10 mt-3 space-y-2"
    >
      <div className="grid grid-cols-2 gap-1.5">
        <div className="min-w-0">
          <label htmlFor={`${id}-amount`} className="block text-xs font-medium text-ink-700">
            Price quoted
          </label>
          <div className="relative mt-1">
            <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center font-mono text-sm text-ink-500">₹</span>
            <input
              id={`${id}-amount`}
              name="amount"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              defaultValue={initialAmount ?? ""}
              placeholder="48,500"
              aria-invalid={error === "price" || undefined}
              aria-describedby={error === "price" ? `${id}-message` : undefined}
              onChange={() => setError(null)}
              className={cn(field(error === "price"), "pr-2 pl-6")}
            />
          </div>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-delivery`} className="block truncate text-xs font-medium text-ink-700">
            Delivery date
          </label>
          <input
            id={`${id}-delivery`}
            name="deliveryDate"
            type="date"
            defaultValue={initialDelivery}
            min={pickupDate ?? undefined}
            aria-invalid={dateInvalid || undefined}
            aria-describedby={`${id}-message`}
            onChange={() => setError(null)}
            // Chrome keeps 24px clear before its calendar button; in half a card that hides the year.
            className={cn(field(dateInvalid), "mt-1 min-w-0 px-2 [&::-webkit-calendar-picker-indicator]:ms-0.5")}
          />
        </div>
      </div>
      {error ? (
        <p id={`${id}-message`} role="alert" className="text-xs text-danger">
          {error === "price"
            ? "Enter the price in whole rupees."
            : error === "date"
              ? "Choose the delivery date."
              : `Delivery cannot be before the pickup on ${pickupDate ? formatIsoDayMonth(pickupDate) : "its date"}.`}
        </p>
      ) : pickupDate ? (
        <p id={`${id}-message`} className="text-xs text-ink-500">
          Pickup is {formatIsoDayMonth(pickupDate)}, so the delivery date can be left for later.
        </p>
      ) : (
        <p id={`${id}-message`} className="sr-only">
          Needed for Quoted.
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" className="h-9 flex-1 rounded-lg bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800">
          {label}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="text-xs font-medium text-ink-500 hover:text-ink-950">
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
