"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Expand } from "lucide-react";
import { Sheet } from "./sheet";
import { sheetIconButton, type SheetSize, type SheetTone } from "./sheet-parts";

/**
 * A side panel that is a page of its own: it has its own address, opens over the page it
 * was opened from, and closing it (the X, Escape, a click outside, or the browser's Back)
 * returns to that page as it was.
 *
 * It is wide and tinted by default, for a page laid out as cards; `eyebrow`, `description`,
 * `footer`, `size` and `tone` are passed on to the panel (see `Sheet`).
 */
export function RouteSheet({
  title,
  children,
  eyebrow,
  description,
  footer,
  size = "lg",
  tone = "tinted",
}: {
  title: ReactNode;
  children: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  size?: SheetSize;
  tone?: SheetTone;
}) {
  const router = useRouter();
  return (
    <Sheet
      open
      // Going Back takes the panel off the page at once, so it slides away first.
      exitFirst
      size={size}
      tone={tone}
      eyebrow={eyebrow}
      description={description}
      footer={footer}
      onClose={() => router.back()}
      title={title}
      actions={
        // The panel's address is the full page's: loading it afresh shows the page itself.
        <button type="button" onClick={() => window.location.reload()} title="Open as a full page" className={sheetIconButton}>
          <Expand aria-hidden="true" className="size-4.5" />
          <span className="sr-only">Open as a full page</span>
        </button>
      }
    >
      {children}
    </Sheet>
  );
}
