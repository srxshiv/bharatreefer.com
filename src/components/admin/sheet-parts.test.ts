import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHold, lockPageScroll, sameSlots, scrollbarGap, SHEET_EXIT_MS } from "./sheet-parts";

describe("scrollbarGap", () => {
  it("is the room a scrollbar takes beside the page", () => {
    expect(scrollbarGap(1280, 1265)).toBe(15);
    expect(scrollbarGap(1280, 1263.4)).toBe(17);
  });

  it("is nothing where scrollbars float over the page", () => {
    expect(scrollbarGap(390, 390)).toBe(0);
  });

  it("ignores a zoomed phone, whose window is narrower or far wider than the page", () => {
    expect(scrollbarGap(300, 390)).toBe(0);
    expect(scrollbarGap(980, 390)).toBe(0);
  });
});

describe("createHold", () => {
  it("takes for the first holder and drops when the last lets go", () => {
    const take = vi.fn();
    const drop = vi.fn();
    const hold = createHold(take, drop);

    const first = hold();
    const second = hold();
    expect(take).toHaveBeenCalledTimes(1);

    first();
    expect(drop).not.toHaveBeenCalled();
    second();
    expect(drop).toHaveBeenCalledTimes(1);
  });

  it("counts each release once, however often it is called", () => {
    const drop = vi.fn();
    const hold = createHold(() => {}, drop);

    const first = hold();
    const second = hold();
    first();
    first();
    expect(drop).not.toHaveBeenCalled();
    second();
    expect(drop).toHaveBeenCalledTimes(1);
  });

  it("takes again after everyone has let go", () => {
    const take = vi.fn();
    const hold = createHold(take, () => {});

    hold()();
    hold()();
    expect(take).toHaveBeenCalledTimes(2);
  });
});

describe("lockPageScroll", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A stand-in for the page: just what the lock reads and writes. */
  function fakePage(windowWidth: number, pageWidth: number) {
    const attributes = new Set<string>();
    const properties = new Map<string, string>();
    vi.stubGlobal("window", { innerWidth: windowWidth });
    vi.stubGlobal("document", {
      documentElement: {
        clientWidth: pageWidth,
        setAttribute: (name: string) => attributes.add(name),
        removeAttribute: (name: string) => attributes.delete(name),
        style: {
          setProperty: (name: string, value: string) => properties.set(name, value),
          removeProperty: (name: string) => properties.delete(name),
        },
      },
    });
    return { attributes, properties };
  }

  it("marks the page and keeps the room its scrollbar took, until the last panel lets go", () => {
    const page = fakePage(1280, 1265);

    const first = lockPageScroll();
    expect(page.attributes.has("data-sheet-lock")).toBe(true);
    expect(page.properties.get("--sheet-scrollbar-gap")).toBe("15px");

    // A second panel over the first: the page is already locked, and stays so when one closes.
    const second = lockPageScroll();
    first();
    expect(page.attributes.has("data-sheet-lock")).toBe(true);

    second();
    expect(page.attributes.has("data-sheet-lock")).toBe(false);
    expect(page.properties.has("--sheet-scrollbar-gap")).toBe(false);
  });
});

describe("sameSlots", () => {
  const node = { type: "p" };

  it("is true when every value is the very same", () => {
    expect(sameSlots({ title: "Truck", children: node, size: "md" }, { title: "Truck", children: node, size: "md" })).toBe(true);
  });

  it("is false when a value differs, even by an equal-looking copy", () => {
    expect(sameSlots({ title: "Truck", children: node }, { title: "Trucks", children: node })).toBe(false);
    expect(sameSlots({ title: "Truck", children: node }, { title: "Truck", children: { type: "p" } })).toBe(false);
  });

  it("is false when one has a name the other lacks", () => {
    expect(sameSlots<Record<string, unknown>>({ title: "Truck" }, { title: "Truck", footer: undefined })).toBe(false);
  });
});

// The panel's styles are in globals.css, where nothing type-checks them against the component.
describe("the side panels' styles", () => {
  const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");

  /** The declarations of the first rule with exactly this selector. */
  function rule(selector: string): string {
    const start = css.indexOf(`\n${selector} {`);
    expect(start, `no rule for ${selector}`).toBeGreaterThan(-1);
    return css.slice(start, css.indexOf("\n}", start));
  }

  it("take as long to leave as the component waits", () => {
    expect(rule("dialog[data-sheet]")).toContain(`transition-duration: ${SHEET_EXIT_MS}ms;`);
    expect(rule("dialog[data-sheet]::backdrop")).toContain(`transition-duration: ${SHEET_EXIT_MS}ms;`);
  });

  it("give every size but the default its own width", () => {
    for (const size of ["sm", "lg", "xl"]) {
      expect(rule(`dialog[data-sheet][data-size="${size}"]`)).toContain("--sheet-width:");
    }
  });

  it("switch the motion off for anyone who asked for less of it", () => {
    const reduced = css.slice(css.indexOf("/* Less motion asked for"));
    expect(reduced).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s+dialog\[data-sheet\],\s+dialog\[data-sheet\]::backdrop,/);
    expect(reduced).toContain("transition: none !important;");
  });
});
