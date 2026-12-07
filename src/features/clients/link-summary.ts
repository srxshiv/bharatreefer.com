import { describeLinkLifetime, type ClientLinkPurpose, type LinkDelivery } from "./link-rules";

// What the desk tells a team member after it tried to email a client their portal link. Plain
// functions, so the wording is tested.

/** "a", "a and b", "a, b and c" */
export function inWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export type LinkSummary = {
  /** True when every address got its email. */
  delivered: boolean;
  text: string;
};

const LINK_WORDS: Record<ClientLinkPurpose, string> = {
  INVITE: "A link to set the portal password",
  RESET: "A link to choose a new portal password",
};

/** One or two sentences on which addresses got their link, and which did not and why. */
export function summariseDeliveries(deliveries: readonly LinkDelivery[]): LinkSummary {
  const emailsWith = (status: LinkDelivery["status"]) =>
    deliveries.filter((delivery) => delivery.status === status).map((delivery) => delivery.email);

  const sent = deliveries.filter((delivery) => delivery.status === "sent");
  const failed = emailsWith("failed");
  const skipped = emailsWith("skipped");
  const tooMany = emailsWith("too-many");
  const unavailable = emailsWith("unavailable");

  const sentences: string[] = [];
  if (sent.length > 0) {
    // Every address of one client gets the same kind of link.
    const purpose = sent[0].purpose;
    sentences.push(
      `${LINK_WORDS[purpose]} was emailed to ${inWords(sent.map((delivery) => delivery.email))}. It works for ${describeLinkLifetime(purpose)}.`,
    );
  }
  if (failed.length > 0) {
    sentences.push(`The email to ${inWords(failed)} could not be sent. Try again in a moment.`);
  }
  if (skipped.length > 0) {
    sentences.push(`Email is not set up on this server, so nothing was sent to ${inWords(skipped)}.`);
  }
  if (tooMany.length > 0) {
    sentences.push(`${inWords(tooMany)} already ${tooMany.length === 1 ? "has" : "have"} several links waiting. Nothing more was sent.`);
  }
  if (unavailable.length > 0) {
    sentences.push(`Nothing was sent to ${inWords(unavailable)}: the client is switched off, or the address was removed.`);
  }
  if (sentences.length === 0) sentences.push("There was no address to email.");

  return { delivered: sent.length > 0 && sent.length === deliveries.length, text: sentences.join(" ") };
}
