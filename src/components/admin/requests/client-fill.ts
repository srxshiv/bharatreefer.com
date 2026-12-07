import type { ClientOption } from "@/features/clients/types";
import type { QuoteFormValues } from "@/features/quotes/schema";
import { formatIndianMobile } from "@/lib/phone";

// What choosing a client does to the contact fields of the desk's "New request" form. Pure, so
// the rule about never overwriting what the team member typed is tested.

/** The fields a chosen client fills in. */
export const CLIENT_FILLED_FIELDS = ["contactName", "companyName", "phone", "email"] as const;
export type ClientFilledField = (typeof CLIENT_FILLED_FIELDS)[number];

/**
 * What the form itself last put in each of those fields, from the client chosen then. A field
 * still holding exactly this is the form's own text, not the team member's.
 */
export type ClientFill = Partial<Record<ClientFilledField, string>>;

/** A client's details as the form's fields hold them: the mobile as it is typed, the primary address. */
export function clientContact(client: ClientOption): Record<ClientFilledField, string> {
  return {
    contactName: client.contactName,
    companyName: client.companyName,
    // Stored as "+919871094268", typed as "98710 94268".
    phone: /^\+91\d{10}$/.test(client.phone) ? formatIndianMobile(client.phone) : client.phone,
    email: client.emails[0] ?? "",
  };
}

/**
 * The contact fields after a client is chosen, or after the choice is cleared (`client` null).
 *
 * Choosing a client fills the name, company, mobile and email from it, but only into fields
 * that are empty or still hold what the previously chosen client put there: anything the team
 * member typed is theirs and stays (a different person to call at that company, say). Clearing
 * the choice empties the fields the client filled and nobody has changed since, so one
 * client's details are not left on a walk-in's request.
 *
 * Returns the new values and the new record of what the form filled in.
 */
export function fillFromClient(
  values: QuoteFormValues,
  filled: ClientFill,
  client: ClientOption | null,
): { values: QuoteFormValues; filled: ClientFill } {
  const next = { ...values };
  const nextFilled: ClientFill = {};
  const contact = client ? clientContact(client) : null;

  for (const field of CLIENT_FILLED_FIELDS) {
    const ours = filled[field] !== undefined && values[field] === filled[field];
    if (!contact) {
      if (ours) next[field] = "";
      continue;
    }
    if (ours || values[field].trim() === "") {
      next[field] = contact[field];
      nextFilled[field] = contact[field];
    }
  }
  return { values: next, filled: nextFilled };
}

/**
 * The client an email address belongs to, if it is one of a listed client's. With no client
 * chosen, a request with such an address is still filed under that client when it is saved
 * (the rule the website's form follows), so the form says so before it is sent.
 */
export function clientWithEmail(clients: ClientOption[], email: string): ClientOption | null {
  const address = email.trim().toLowerCase();
  if (address === "") return null;
  return clients.find((client) => client.emails.some((own) => own.toLowerCase() === address)) ?? null;
}
