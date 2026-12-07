import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NewRequestForm } from "@/components/admin/requests/new-request-form";
import { requireUser } from "@/features/auth/session";
import { listClientOptions } from "@/features/clients/data";
import { getSiteContent } from "@/features/content/data";

export const metadata: Metadata = {
  title: "New request",
};

// Renders complete on the server (one round trip): no skeleton flash.
export const instant = false;

/**
 * Where staff and admins enter a request for a customer who called, messaged or came in, or
 * book dedicated trucks for a registered client. `?client=<id>` (the "New request for this
 * client" button on a client's page) opens it with that client already chosen.
 */
export default async function NewRequestPage({ searchParams }: PageProps<"/desk/new">) {
  const [{ client }, user, { fleet, bands }, clients] = await Promise.all([
    searchParams,
    requireUser(),
    getSiteContent(),
    listClientOptions(),
  ]);
  // The id is from the address: only a client the picker offers (not switched off) is chosen.
  const wanted = typeof client === "string" && client !== "" ? client : null;
  const chosen = wanted ? (clients.find((option) => option.id === wanted) ?? null) : null;

  return (
    <div className="max-w-2xl space-y-6">
      <Link
        href="/desk"
        prefetch
        className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ice-700 hover:text-ink-950"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Quote requests
      </Link>
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-950">New request</h1>
        <p className="mt-1 text-sm text-ink-500">
          For a customer who called, sent a message or came in. It is handled like a request from the
          website: it starts as New, dispatch gets the usual alert, and it shows who entered it. Choose the
          client if they are registered, so it is filed under them; for a registered client it can also be
          a dedicated booking, which is booked straight away. Your promo code is filled in, so it counts as
          your customer; change or clear it if someone else brought them.
        </p>
      </div>
      <NewRequestForm
        // A fresh form when the address names another client: this page can stay mounted between visits.
        key={chosen?.id ?? "none"}
        fleet={fleet}
        bands={bands}
        promoCode={user.promoCode}
        clients={clients}
        initialClientId={chosen?.id ?? null}
        clientUnavailable={wanted !== null && chosen === null}
        isAdmin={user.role === "ADMIN"}
      />
    </div>
  );
}
