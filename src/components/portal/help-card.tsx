import { Mail, MessageCircle, Phone } from "lucide-react";
import { card, primaryButton, secondaryButton } from "@/components/admin/ui";
import type { BusinessInfo } from "@/config/site";
import { cn } from "@/lib/cn";
import { formatHours } from "@/lib/hours";
import { formatIndianMobile } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";

/**
 * How to reach the desk about a request. A client cannot change a request in the portal, so
 * its page always ends with a person to call. `about` names the request in the WhatsApp and
 * email that open, so the desk knows which one it is.
 */
export function HelpCard({
  business,
  title = "Need to change something?",
  body = "Dates, weight, the address or anything else: tell our desk and we will update it for you.",
  about,
  className,
}: {
  business: BusinessInfo;
  title?: string;
  body?: string;
  /** "request BR-7K3Q9F (Ludhiana to Mumbai)" */
  about?: string;
  className?: string;
}) {
  const message = about ? `Hello, this is about ${about}.` : "Hello, I have a question about my client portal.";
  const subject = about ? `About ${about}` : "Client portal";
  return (
    <section className={cn(card, "p-5 sm:p-6", className)}>
      <h2 className="font-sans text-base font-semibold text-ink-950">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-ink-500">
        {body} We are open {formatHours(business.hours)}.
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <a href={`tel:${business.phone}`} className={cn(primaryButton, "font-mono")}>
          <Phone aria-hidden="true" className="size-4" />
          Call {formatIndianMobile(business.phone)}
        </a>
        {business.whatsapp ? (
          <a href={whatsappLink(business.whatsapp, message)} target="_blank" rel="noopener noreferrer" className={secondaryButton}>
            <MessageCircle aria-hidden="true" className="size-4" />
            WhatsApp
          </a>
        ) : null}
        <a href={`mailto:${business.email}?subject=${encodeURIComponent(subject)}`} className={secondaryButton}>
          <Mail aria-hidden="true" className="size-4" />
          Email
        </a>
      </div>
    </section>
  );
}
