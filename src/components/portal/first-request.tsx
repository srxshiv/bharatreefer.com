import Link from "next/link";
import { ClipboardCheck, Inbox, Navigation, PackageCheck, Plus, Truck } from "lucide-react";
import { PendingHint } from "@/components/admin/pending-hint";
import { card, primaryButton } from "@/components/admin/ui";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { cn } from "@/lib/cn";

const STEPS = [
  { Icon: Inbox, title: "Received", body: "Your request reaches our desk at once." },
  { Icon: ClipboardCheck, title: "Booked", body: "We agree the price and the dates with you." },
  { Icon: Truck, title: "Truck allotted", body: "You see the truck's number and its driver." },
  { Icon: Navigation, title: "On the road", body: "Follow it with the live tracking link." },
  { Icon: PackageCheck, title: "Delivered", body: "It stays here for your records." },
];

/** The "New request" button, as the portal's pages show it beside their headings. */
export function NewRequestLink({ className, label = "New request" }: { className?: string; label?: string }) {
  return (
    <Link href={`${CLIENT_HOME}/new`} prefetch className={cn(primaryButton, "relative", className)}>
      <Plus aria-hidden="true" className="size-4" />
      {label}
      <PendingHint />
    </Link>
  );
}

/**
 * What a client with no requests yet sees in place of empty lists and charts: what the portal
 * will do for them, and the one thing to do next.
 */
export function FirstRequest({ className }: { className?: string }) {
  return (
    <section className={cn(card, "frost-glow overflow-hidden p-6 sm:p-10", className)}>
      <p className="caption text-ice-700">Start here</p>
      <h2 className="mt-2 max-w-xl text-2xl/tight font-semibold tracking-tight text-ink-950 sm:text-3xl/tight">
        Send your first request
      </h2>
      <p className="mt-3 max-w-xl leading-7 text-ink-600">
        Tell us what needs to move, from where to where, and when. Your company&apos;s details are already filled in.
        From then on this page follows the load for you.
      </p>

      <ol className="mt-8 grid gap-x-4 gap-y-5 sm:grid-cols-5">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-3 sm:block">
            <span className="grid size-10 shrink-0 place-items-center rounded-full border border-frost-300 bg-surface text-ice-700">
              <step.Icon aria-hidden="true" className="size-4.5" />
            </span>
            <div className="min-w-0 sm:mt-3">
              <p className="text-sm font-semibold text-ink-950">
                <span className="font-mono text-ink-400">{index + 1}. </span>
                {step.title}
              </p>
              <p className="mt-0.5 text-sm leading-5 text-ink-500">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <NewRequestLink label="Send a request" className="mt-8 w-full sm:w-auto" />
    </section>
  );
}
