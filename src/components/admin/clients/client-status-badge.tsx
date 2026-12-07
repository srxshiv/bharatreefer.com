import { CLIENT_STATUS_LABELS, type ClientStatus } from "@/features/clients/status";
import { cn } from "@/lib/cn";

const STYLES: Record<ClientStatus, string> = {
  ACTIVE: "bg-success-soft text-success",
  INVITED: "bg-saffron-50 text-saffron-600",
  DISABLED: "border border-frost-300 text-ink-600",
};

/** Where a client's portal account stands: active, invited but not yet signed in, or switched off. */
export function ClientStatusBadge({ status, className }: { status: ClientStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap",
        STYLES[status],
        className,
      )}
    >
      {CLIENT_STATUS_LABELS[status]}
    </span>
  );
}
