/** Quote pipeline stages, in the order dispatch works through them. Matches `QuoteStatus` in the schema. */
export const QUOTE_STATUSES = [
  "NEW",
  "CONTACTED",
  "QUOTED",
  "COMPLETED",
  "LOST",
  "SPAM",
] as const;

export type QuoteStatusId = (typeof QUOTE_STATUSES)[number];

export const STATUS_LABELS: Record<QuoteStatusId, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUOTED: "Quoted",
  COMPLETED: "Completed",
  LOST: "Lost",
  SPAM: "Spam",
};

/** One line on what each stage means, shown next to the status picker. */
export const STATUS_HINTS: Record<QuoteStatusId, string> = {
  NEW: "Just received, nobody has responded yet.",
  CONTACTED: "Dispatch has spoken to the customer.",
  QUOTED: "Price and date agreed: the load is booked and goes on a truck. Needs the quote and a pickup or delivery date.",
  COMPLETED: "The load was delivered.",
  LOST: "The customer did not go ahead.",
  SPAM: "Not a real request. Hidden from the main list.",
};

/** What Quoted means for a dedicated booking, which is booked without a price or a date. */
export const DEDICATED_QUOTED_HINT = "Booked: dedicated trucks for this client. No price or date is needed; it goes on a truck as it is.";

/** The hint for a stage, worded for the kind of request. */
export function statusHint(status: QuoteStatusId, dedicated = false): string {
  return dedicated && status === "QUOTED" ? DEDICATED_QUOTED_HINT : STATUS_HINTS[status];
}

export function isQuoteStatus(value: unknown): value is QuoteStatusId {
  return typeof value === "string" && (QUOTE_STATUSES as readonly string[]).includes(value);
}

/** Something a request still lacks before it can be Quoted. */
export type QuotedRequirement = "price" | "date";

/**
 * What a request still needs before it can be Quoted, which means booked: a price and at
 * least one of the pickup and delivery dates. A dedicated booking needs neither. Empty when
 * it can be booked as it stands. The panel asks for what is missing before it tries the move;
 * the save applies the same rule on the server.
 */
export function missingForQuoted(quote: {
  dedicated: boolean;
  quotedAmount: number | null;
  pickupDate: Date | string | null;
  deliveryDate: Date | string | null;
}): QuotedRequirement[] {
  if (quote.dedicated) return [];
  const missing: QuotedRequirement[] = [];
  if (quote.quotedAmount === null) missing.push("price");
  if (!quote.pickupDate && !quote.deliveryDate) missing.push("date");
  return missing;
}

/**
 * What to tell someone who tried to set a request to Quoted too early, naming what is missing:
 * "Quoted means booked: enter the quote and set a pickup or delivery date first."
 */
export function quotedRequirementsMessage(missing: QuotedRequirement[]): string {
  const steps = [
    ...(missing.includes("price") ? ["enter the quote"] : []),
    ...(missing.includes("date") ? ["set a pickup or delivery date"] : []),
  ];
  return `Quoted means booked: ${steps.join(" and ")} first.`;
}
