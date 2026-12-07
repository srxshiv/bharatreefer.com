import type { MaterialId } from "@/config/materials";
import { formatInr, formatLoadSize } from "@/lib/format";

type Load = {
  reference: string;
  originCity: string;
  destinationCity: string;
  material: MaterialId;
  /** Null on a dedicated booking, which has no weight. */
  quantityKg: number | null;
  /** What a dedicated booking carries, when it was written down. */
  loadDescription?: string | null;
  dedicated?: boolean;
};

/** Band labels for the message text, keyed by material id. */
export type BandLabels = Record<MaterialId, string>;

/** "Ludhiana to Mumbai, 12,500 kg frozen", or for a dedicated booking "…, dedicated frozen truck, 14 pallets". */
function describe(load: Load, labels: BandLabels): string {
  const route = `${load.originCity} to ${load.destinationCity}`;
  const band = labels[load.material].toLowerCase();
  if (load.quantityKg !== null) return `${route}, ${formatLoadSize(load)} ${band}`;
  const details = load.loadDescription?.trim();
  return `${route}, dedicated ${band} truck${details ? `, ${details}` : ""}`;
}

/** WhatsApp message a customer sends to the business after requesting a quote. */
export function customerWhatsappMessage(load: Load, labels: BandLabels): string {
  return `Hello, I sent quote request ${load.reference} on your website (${describe(load, labels)}).`;
}

/** WhatsApp message dispatch sends to a customer about their request. */
export function dispatchWhatsappMessage(
  load: Load & { contactName: string; quotedAmount: number | null },
  businessName: string,
  labels: BandLabels,
): string {
  // A dedicated booking was never a request for a quote: it is booked from the start.
  const about = load.dedicated ? "booking" : "quote request";
  const opening = `Hello ${load.contactName}, this is ${businessName} about your ${about} ${load.reference} (${describe(load, labels)}).`;
  return load.quotedAmount === null
    ? opening
    : `${opening} Our quote for this load is ${formatInr(load.quotedAmount)}.`;
}

/** Opening message for the general "WhatsApp us" link on the public site. */
export const GENERAL_WHATSAPP_MESSAGE = "Hello, I would like a quote for a refrigerated load.";
