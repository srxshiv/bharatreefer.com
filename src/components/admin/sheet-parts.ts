import { cn } from "@/lib/cn";

/*
 * Class sets and small helpers for the side panels (sheet.tsx). They live outside the
 * component's file because that one is a client module: a server component importing a
 * plain value from it would be handed a reference, not the value. These can be imported
 * from anywhere.
 */

/** How wide a panel is from 640px up. Phones always get the full width. */
export type SheetSize = "sm" | "md" | "lg" | "xl";

/** "tinted" gives the body a faint tint, for content laid out as cards. */
export type SheetTone = "plain" | "tinted";

/** How long a panel takes to slide away. The same number is in globals.css ("Side panels"). */
export const SHEET_EXIT_MS = 220;

/** A quiet square button for a panel's header: close, open as a page, or an action beside them. */
export const sheetIconButton = cn(
  "inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-500 transition-colors sm:size-9",
  "hover:bg-frost-100 hover:text-ink-950 active:bg-frost-200",
  // The page-wide focus ring is dim against the dark theme's panels; this one is not.
  "dark:focus-visible:outline-ice-300",
);

/** A panel's title, for panels that build their own heading. A title given as text gets it already. */
export const sheetTitle = "text-lg font-semibold text-ink-950";

/**
 * The room the page's scrollbar takes: the window is that much wider than the page. It is 0
 * where scrollbars float over the page (phones, most Macs). A zoomed phone can report a
 * window narrower than the page, or far wider: neither is a scrollbar.
 */
export function scrollbarGap(windowWidth: number, pageWidth: number): number {
  const gap = Math.round(windowWidth - pageWidth);
  return gap > 0 && gap <= 64 ? gap : 0;
}

/**
 * Counts who is holding something: `take` runs when the first holder arrives, `drop` when
 * the last one lets go. Each holder gets its own release, which is safe to call twice.
 */
export function createHold(take: () => void, drop: () => void): () => () => void {
  let holders = 0;
  return function hold() {
    if (holders === 0) take();
    holders += 1;
    let held = true;
    return function release() {
      if (!held) return;
      held = false;
      holders -= 1;
      if (holders === 0) drop();
    };
  };
}

/**
 * Stops the page behind a panel from scrolling until the release it returns is called.
 * Panels can overlap (a request opened from a truck): the page scrolls again when the last
 * one has let go. The room the scrollbar took is kept as padding, so the page does not
 * jump sideways; the rule that reads it is in globals.css. Call it before showModal(),
 * which hides the scrollbar itself.
 */
export const lockPageScroll = createHold(
  () => {
    const page = document.documentElement;
    page.style.setProperty("--sheet-scrollbar-gap", `${scrollbarGap(window.innerWidth, page.clientWidth)}px`);
    page.setAttribute("data-sheet-lock", "");
  },
  () => {
    const page = document.documentElement;
    page.removeAttribute("data-sheet-lock");
    page.style.removeProperty("--sheet-scrollbar-gap");
  },
);

/** True when two sets of props hold the very same values, name by name. */
export function sameSlots<T extends Record<string, unknown>>(a: T, b: T): boolean {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => Object.is(a[name], b[name]));
}
