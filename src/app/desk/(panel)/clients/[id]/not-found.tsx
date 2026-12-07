import Link from "next/link";
import { secondaryButton } from "@/components/admin/ui";

export default function ClientNotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-bold tracking-tight text-ink-950">Client not found</h1>
      <p className="mt-2 text-ink-500">The link may be incomplete, or it is not a client&apos;s address.</p>
      <Link href="/desk/clients" className={`${secondaryButton} mt-6`}>
        Back to clients
      </Link>
    </div>
  );
}
