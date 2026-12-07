import type { Metadata } from "next";
import { ClientList } from "@/components/admin/clients/client-list";
import { requireAdmin } from "@/features/auth/session";
import { listClients } from "@/features/clients/data";

export const metadata: Metadata = {
  title: "Clients",
};

// Renders complete on the server (one round trip): no skeleton flash.
export const instant = false;

/** Admins add and manage the companies that have a client portal account. */
export default async function ClientsPage() {
  const [, clients] = await Promise.all([requireAdmin(), listClients()]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-950">Clients</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">
          The companies you deliver for. Each has a portal account where they follow their requests and
          trucks and send new ones. A client can have several email addresses: any of them signs in, and
          every email about their requests goes to all of them.
        </p>
      </div>

      <div>
        <ClientList clients={clients} />
      </div>
    </div>
  );
}
