"use client";

import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  lockPageScroll,
  sameSlots,
  SHEET_EXIT_MS,
  sheetIconButton,
  sheetTitle,
  type SheetSize,
  type SheetTone,
} from "./sheet-parts";

export type { SheetSize, SheetTone } from "./sheet-parts";

/** Everything a panel shows. Kept together so the last of it can stay on show while it closes. */
type Slots = {
  title: ReactNode;
  eyebrow: ReactNode;
  description: ReactNode;
  children: ReactNode;
  status: ReactNode;
  actions: ReactNode;
  footer: ReactNode;
  size: SheetSize;
  tone: SheetTone;
};

/**
 * How long a panel that slid away first waits to be taken off the page before it comes back.
 * Going Back takes a few milliseconds; this is only for a close that did not close it.
 */
const RETURN_MS = 1000;

/** Tells the helpers below which kind of panel they are in. */
const ToneContext = createContext<SheetTone>("plain");

/** Whether there is anything to draw: React draws nothing for these. */
function filled(node: ReactNode): boolean {
  return node !== null && node !== undefined && typeof node !== "boolean" && node !== "";
}

/** How long to wait for a panel to slide away: no time for anyone who asked their device for less motion. */
function exitWait(): number {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : SHEET_EXIT_MS;
}

/**
 * Whether the browser can keep a closed dialog on top of the page while it slides away (the
 * `overlay` property: Chrome and Edge so far). Elsewhere a closed dialog drops under the
 * page at once, so there it just disappears, as it always has.
 */
function staysOnTopWhileClosing(dialog: HTMLDialogElement): boolean {
  return "overlay" in dialog.style || (typeof CSS !== "undefined" && CSS.supports("overlay", "auto"));
}

/**
 * Where the keyboard starts in a panel that has just opened: on Close. Left to itself the
 * browser picks the first control it finds, which in some browsers is a text field in the
 * body, and on a phone that brings the keyboard up over a panel nobody meant to type in.
 *
 * A field marked `data-autofocus` gets it instead, on a device with a mouse or trackpad.
 * (React's `autoFocus` cannot do this for content that arrives with the panel: it runs
 * before the panel is on show, when nothing in it can take focus. It does work for content
 * that arrives later.)
 */
function focusOnOpen(dialog: HTMLDialogElement, closeButton: HTMLElement | null) {
  const asked = window.matchMedia("(pointer: fine)").matches ? dialog.querySelector<HTMLElement>("[data-autofocus]") : null;
  asked?.focus({ preventScroll: true });
  if (!asked || document.activeElement !== asked) closeButton?.focus({ preventScroll: true });
}

/**
 * Marks the panel once its body has scrolled (`data-scrolled`) and while there is more below
 * (`data-more`); the styles draw an edge under the header and over the footer from those.
 * The browser reports when the two markers at the ends of the body come and go, so nothing
 * is measured while scrolling, and content that arrives later is noticed too.
 */
function watchEdges(dialog: HTMLDialogElement, body: HTMLElement | null, top: HTMLElement | null, bottom: HTMLElement | null) {
  if (!body || !top || !bottom || typeof IntersectionObserver === "undefined") return () => {};
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        dialog.toggleAttribute(entry.target === top ? "data-scrolled" : "data-more", !entry.isIntersecting);
      }
    },
    { root: body },
  );
  observer.observe(top);
  observer.observe(bottom);
  return () => observer.disconnect();
}

/**
 * A modal panel: floats in from the right on wider screens and rises from the bottom on
 * phones. Escape, the close button and a click outside all close it, through `onClose`.
 * The page behind is dimmed and does not scroll. Its look and motion beyond these classes
 * are in globals.css ("Side panels").
 *
 * The header and the footer stay put while the body scrolls, and get an edge only once
 * there is something scrolled under them. The keyboard starts on Close, and goes back to
 * whatever opened the panel when it closes.
 *
 * - `title`: text, or your own heading (`sheetTitle` from sheet-parts.ts is its type).
 * - `eyebrow`: a small caption above the title, saying what kind of thing this is.
 * - `description`: a line under the title.
 * - `actions`: buttons beside the close button; give them `sheetIconButton`.
 * - `status`: the result of the last action, along the bottom.
 * - `footer`: buttons that stay at the bottom (see `SheetFooter`). To submit a form in the
 *   body from here, give the form an id and the button `form={thatId}`.
 * - `size`: "sm" for a short form, "md" (the default), "lg" for two columns such as a
 *   whole request, "xl" for a table. Phones always get the full width.
 * - `tone`: "tinted" tints the body, for content laid out as cards (`SheetSection` then
 *   draws itself as one). "plain", the default, suits a single form or a list.
 * - `exitFirst`: for a panel that is gone the moment it closes (a route panel).
 *
 * To start the keyboard in a field instead of on Close, mark the field `data-autofocus`.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  status,
  actions,
  size = "md",
  eyebrow,
  description,
  footer,
  tone = "plain",
  exitFirst = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Result of the last action, shown along the bottom. The page behind is dimmed, so it goes here. */
  status?: ReactNode;
  /** Buttons or links shown beside the close button. */
  actions?: ReactNode;
  size?: SheetSize;
  eyebrow?: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  tone?: SheetTone;
  /**
   * Slides the panel away first and calls `onClose` once it has gone. For a panel whose
   * `onClose` takes it off the page (a route panel going Back): removed at once, there
   * would be nothing left to slide. `onClose` must then really close it; a panel still
   * here a second later comes back.
   */
  exitFirst?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  /** Set from the moment an `exitFirst` panel starts to slide away until it is closed, or back. */
  const leaving = useRef<number | null>(null);
  /** How many "close" events are still to come from our own close() calls. */
  const ownCloses = useRef(0);
  const pressedOutside = useRef(false);
  /** The opening the body was last scrolled back to the top for. */
  const scrolledFor = useRef(-1);
  const titleId = useId();
  const descriptionId = useId();

  // Whoever opens a panel usually stops passing its content the moment it closes (the truck
  // is no longer chosen), so the panel would slide away empty. The last content it showed
  // while open is kept, and shown until it has gone.
  const live: Slots = { title, eyebrow, description, children, status, actions, footer, size, tone };
  const [phase, setPhase] = useState<"closed" | "open" | "closing">(open ? "open" : "closed");
  const [kept, setKept] = useState<Slots | null>(null);
  const [opens, setOpens] = useState(0);
  const [run, setRun] = useState(0);
  if (open) {
    if (phase !== "open") {
      setPhase("open");
      setOpens(opens + 1);
      // Opened again while still sliding away: its content starts afresh, as it would have
      // had the panel finished closing.
      if (phase === "closing") setRun(run + 1);
    }
    if (kept === null || !sameSlots(kept, live)) setKept(live);
  } else if (phase === "open") {
    setPhase("closing");
  }
  const closing = !open && phase === "closing";
  const shown = closing && kept !== null ? kept : live;
  const tinted = shown.tone === "tinted";
  const hasFooter = filled(shown.footer);

  // Once it has slid away, the kept content is let go.
  useEffect(() => {
    if (phase !== "closing") return;
    const timer = window.setTimeout(() => {
      setPhase("closed");
      setKept(null);
    }, SHEET_EXIT_MS + 80);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // A layout effect, so its cleanup runs while the panel is still on the page. Closing there
  // matters twice over: Next.js keeps a page mounted but hidden after navigating away, and a
  // modal left open would make the next page unclickable; and a dialog closed before it is
  // taken off the page hands the keyboard back to whatever opened it, which one removed
  // while open does not.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const slidesAway = staysOnTopWhileClosing(dialog);
    dialog.toggleAttribute("data-exit", slidesAway);
    dialog.removeAttribute("data-scrolled");
    dialog.removeAttribute("data-more");
    // Before showModal(): the lock measures the page's scrollbar, which showModal() hides.
    const release = lockPageScroll();
    try {
      if (!dialog.open) dialog.showModal();
    } catch (error) {
      // Never leave the page locked behind a panel that did not open.
      release();
      throw error;
    }
    focusOnOpen(dialog, closeRef.current);
    // A new opening starts at the top. A page Next.js had hidden and shows again keeps its place.
    if (scrolledFor.current !== opens) {
      scrolledFor.current = opens;
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    }
    const stopWatching = watchEdges(dialog, bodyRef.current, topRef.current, bottomRef.current);
    return () => {
      stopWatching();
      // A panel that slid away first is already out of sight: nothing is left to wait for.
      const away = leaving.current !== null;
      if (leaving.current !== null) window.clearTimeout(leaving.current);
      leaving.current = null;
      dialog.removeAttribute("data-leaving");
      const wait = dialog.open && slidesAway && !away ? exitWait() : 0;
      if (dialog.open) {
        ownCloses.current += 1;
        dialog.close();
      }
      // The page gets its scrollbar back once the panel has gone, not under it as it slides.
      if (wait > 0) window.setTimeout(release, wait);
      else release();
    };
  }, [open, opens]);

  function requestClose() {
    const dialog = ref.current;
    // A panel already closed or on its way out has nothing more to close. Without this, a
    // second click or Escape made a route panel go Back twice.
    if (!open || !dialog?.open || leaving.current !== null) return;
    const wait = exitFirst ? exitWait() : 0;
    if (wait === 0) {
      onClose();
      return;
    }
    // Still open while it slides, so the page behind stays out of reach until it has gone.
    dialog.setAttribute("data-leaving", "");
    leaving.current = window.setTimeout(() => {
      // Normally the end of this panel: the cleanup above stops the timer set here.
      leaving.current = window.setTimeout(() => {
        // Still on the page, so `onClose` did not close it (Back led to this same panel
        // again). It comes back rather than staying open and out of sight.
        leaving.current = null;
        dialog.removeAttribute("data-leaving");
        if (!dialog.open && dialog.isConnected) dialog.showModal();
      }, RETURN_MS);
      onClose();
    }, wait);
  }

  return (
    <dialog
      ref={ref}
      data-sheet=""
      data-size={shown.size}
      aria-labelledby={titleId}
      aria-describedby={filled(shown.description) ? descriptionId : undefined}
      // Closed and sliding away it is still drawn for a moment: nothing in it can be reached.
      inert={closing}
      // Only the person closes it (Escape, the X, a click outside), and always through onClose.
      onCancel={(event) => {
        // A file field inside the panel sends "cancel" too, when its picker is dismissed.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        requestClose();
      }}
      // The dialog's own "close" event also follows every close() made here (the panel
      // unmounting, React re-running the effect in development), a moment later: treating
      // those as the person closing it made route panels go Back twice, so they are counted
      // and skipped. What is left is the browser closing the dialog by itself, which it does
      // when Escape or the phone's Back comes a second time with no tap in between and it
      // will not be refused again. The page then has to hear of it, or it would go on
      // thinking the panel is open and never open it again.
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        if (ownCloses.current > 0) {
          ownCloses.current -= 1;
          return;
        }
        // Sliding away first: `onClose` is on its way, or has been called already.
        if (!open || event.currentTarget.open || leaving.current !== null) return;
        onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // Only a press that began on the dimmed page. Selecting text in a field and letting
        // go beyond the panel's edge is a click on the dialog too, and must not close it.
        if (event.target === event.currentTarget && pressedOutside.current) requestClose();
        pressedOutside.current = false;
      }}
      className="m-0 flex-col overflow-hidden bg-surface p-0 text-ink-900 open:flex"
    >
      <div data-sheet-header="" className="relative z-10 shrink-0 bg-surface">
        {/* Phones: the bar a bottom sheet carries. It is for show; the sheet does not drag. */}
        <div aria-hidden="true" className="flex justify-center pt-2 sm:hidden">
          <span className="h-1 w-9 rounded-full bg-frost-300" />
        </div>
        <div className="flex items-start gap-3 px-5 pt-2.5 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
          <div className="min-w-0 flex-1">
            <Fragment key={run}>
              {filled(shown.eyebrow) ? <div className="caption mb-1 text-ink-500">{shown.eyebrow}</div> : null}
              <div id={titleId} className="min-w-0">
                {typeof shown.title === "string" ? <h2 className={cn(sheetTitle, "break-words")}>{shown.title}</h2> : shown.title}
              </div>
              {filled(shown.description) ? (
                <div id={descriptionId} className="mt-1 text-sm break-words text-ink-500">
                  {shown.description}
                </div>
              ) : null}
            </Fragment>
          </div>
          {/* Pulled up and out a little, so the icons line up with the title and the panel's edge. */}
          <div className="-mt-1.5 -mr-2 flex shrink-0 items-center gap-0.5 sm:-mt-1">
            <Fragment key={run}>{shown.actions}</Fragment>
            <button ref={closeRef} type="button" onClick={requestClose} title="Close" className={sheetIconButton}>
              <X aria-hidden="true" className="size-5" />
              <span className="sr-only">Close</span>
            </button>
          </div>
        </div>
      </div>

      <ToneContext.Provider value={shown.tone}>
        {/* min-h-0 lets the body scroll inside the panel's height in every browser. */}
        <div
          ref={bodyRef}
          data-sheet-body=""
          className={cn("min-h-0 flex-auto overflow-y-auto overscroll-contain", tinted && "bg-frost-50")}
        >
          {/* A marker at each end of the body: see watchEdges. They take up no room. */}
          <div ref={topRef} aria-hidden="true" className="pointer-events-none -mb-px h-px" />
          <div
            className={cn(
              "px-5 sm:px-6 sm:pb-6",
              // The last thing in the panel keeps clear of a phone's home bar.
              hasFooter ? "pb-5" : "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
              tinted ? "pt-5 sm:pt-6" : "pt-2",
            )}
          >
            <Fragment key={run}>{shown.children}</Fragment>
          </div>
          <div ref={bottomRef} aria-hidden="true" className="pointer-events-none -mt-px h-px" />
        </div>
      </ToneContext.Provider>

      {/* Always here, even when empty, so screen readers announce what arrives in it. */}
      <div
        data-sheet-status=""
        aria-live="polite"
        className={cn(
          "relative z-10 shrink-0 bg-surface px-5 pt-3 empty:hidden sm:px-6",
          hasFooter ? "pb-0" : "pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3",
        )}
      >
        <Fragment key={run}>{shown.status}</Fragment>
      </div>
      {hasFooter ? (
        <div
          data-sheet-footer=""
          className="relative z-10 shrink-0 bg-surface px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4"
        >
          <Fragment key={run}>{shown.footer}</Fragment>
        </div>
      ) : null}
    </dialog>
  );
}

/**
 * A titled group inside a panel's body. In a tinted panel it draws itself as a card; in a
 * plain one it is just the heading and what is under it (`card` settles it either way).
 * Stack several with `space-y-4` (cards) or `space-y-8` (plain).
 */
export function SheetSection({
  title,
  description,
  actions,
  card,
  children,
  className,
}: {
  title?: ReactNode;
  /** A line under the title: what this part is for. */
  description?: ReactNode;
  /** A button or link level with the title. */
  actions?: ReactNode;
  card?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const tone = useContext(ToneContext);
  const boxed = card ?? tone === "tinted";
  const headed = filled(title) || filled(description) || filled(actions);
  return (
    <section className={cn(boxed && "rounded-xl border border-frost-200 bg-surface p-4 sm:p-5", className)}>
      {headed ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-40">
            {filled(title) ? <h3 className="text-base font-semibold text-ink-950">{title}</h3> : null}
            {filled(description) ? <p className={cn("text-sm text-ink-500", filled(title) && "mt-1")}>{description}</p> : null}
          </div>
          {filled(actions) ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/**
 * Lays out a panel's `footer`: the buttons at the right with the main one last, and on
 * phones stacked full width with the main one on top. `aside` sits at the other end, for a
 * short note or a lesser action such as Delete.
 */
export function SheetFooter({ children, aside, className }: { children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between", className)}>
      {filled(aside) ? <div className="min-w-0 text-sm text-ink-500">{aside}</div> : null}
      <div className="flex flex-col-reverse gap-2 sm:ml-auto sm:flex-row sm:items-center">{children}</div>
    </div>
  );
}
