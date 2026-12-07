import {
  CalendarDays,
  CircleX,
  ClipboardCheck,
  Hourglass,
  Inbox,
  IndianRupee,
  Navigation,
  PackageCheck,
  Truck,
  type LucideIcon,
} from "lucide-react";
import type { TimelineEvent } from "@/features/portal/timeline";
import { cn } from "@/lib/cn";

const ICONS = {
  received: Inbox,
  review: Hourglass,
  booked: ClipboardCheck,
  closed: CircleX,
  price: IndianRupee,
  date: CalendarDays,
  truck: Truck,
  road: Navigation,
  delivered: PackageCheck,
} satisfies Record<string, LucideIcon>;

function iconFor(event: Pick<TimelineEvent, "kind" | "status">): keyof typeof ICONS {
  switch (event.kind) {
    case "received":
      return "received";
    case "status":
      if (event.status === "QUOTED") return "booked";
      if (event.status === "COMPLETED") return "delivered";
      if (event.status === "LOST") return "closed";
      return event.status === "CONTACTED" ? "review" : "received";
    case "price":
      return "price";
    case "pickup":
    case "delivery":
      return "date";
    case "truck-allotted":
      return "truck";
    case "on-the-road":
      return "road";
    case "delivered":
      return "delivered";
  }
}

/** Good news is green, a truck moving is the brand's navy, a closed request is grey; the rest is calm. */
function toneFor(event: Pick<TimelineEvent, "kind" | "status">): string {
  if (event.kind === "delivered" || (event.kind === "status" && event.status === "COMPLETED")) return "bg-success-soft text-success";
  if (event.kind === "status" && event.status === "QUOTED") return "bg-success-soft text-success";
  if (event.kind === "on-the-road") return "bg-navy-900 text-white";
  if (event.kind === "status" && event.status === "LOST") return "bg-frost-100 text-ink-500";
  return "bg-ice-50 text-ice-700";
}

/** The round marker in front of an entry of a timeline or of the updates feed. */
export function EventIcon({ event, className }: { event: Pick<TimelineEvent, "kind" | "status">; className?: string }) {
  const Icon = ICONS[iconFor(event)];
  return (
    <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-full", toneFor(event), className)}>
      <Icon className="size-4" />
    </span>
  );
}
