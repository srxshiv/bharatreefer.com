"use server";

import { refreshAdminData } from "@/features/auth/refresh-admin";
import { requireAdmin } from "@/features/auth/session";
import { db } from "@/lib/db";
import {
  addClientEmail,
  createClient,
  isClientId,
  removeClientEmail,
  setClientAccess,
  setClientNotes,
  setPrimaryClientEmail,
  updateClient,
} from "./data";
import { inWords, summariseDeliveries, type LinkSummary } from "./link-summary";
import {
  CLIENT_DETAIL_FIELDS,
  MAX_CLIENT_EMAILS,
  clientDetailsSchema,
  clientEmailSchema,
  clientNotesSchema,
  fieldErrorsOf,
  parseClientEmails,
  type ClientDetailField,
} from "./schema";
import { sendClientLink } from "./tokens";

// The desk's client actions. Admins only: each one checks the role itself, and so does every
// data function it calls. Staff only ever get the client picker.

export type ClientFormState = {
  error?: string;
  success?: string;
};

export type NewClientField = ClientDetailField | "emails" | "notes";

export type NewClientState =
  | { status: "error"; message: string; fieldErrors?: Partial<Record<NewClientField, string>> }
  | {
      status: "success";
      id: string;
      companyName: string;
      /** Whether each address was emailed its link to set the password. */
      links: LinkSummary;
      /** Earlier requests sent from the client's addresses, now filed under it. */
      linked: number;
    };

const GONE = "This client no longer exists.";
const TAKEN = "already belongs to another client";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function readDetails(formData: FormData) {
  return clientDetailsSchema.safeParse(
    Object.fromEntries(CLIENT_DETAIL_FIELDS.map((name) => [name, field(formData, name)])),
  );
}

function linkedNote(linked: number): string {
  if (linked === 0) return "";
  return ` ${linked} earlier ${linked === 1 ? "request" : "requests"} from ${linked === 1 ? "this address is" : "these addresses are"} now filed under the client.`;
}

/**
 * Adds a client and emails each of its addresses the link that sets the portal password.
 * Requests already sent from those addresses are filed under the client.
 */
export async function createClientAccount(formData: FormData): Promise<NewClientState> {
  await requireAdmin();

  const details = readDetails(formData);
  const notes = clientNotesSchema.safeParse(field(formData, "notes"));
  const emails = parseClientEmails(formData.getAll("emails").filter((value) => typeof value === "string"));

  const fieldErrors: Partial<Record<NewClientField, string>> = details.success
    ? {}
    : fieldErrorsOf<ClientDetailField>(details.error);
  if (!notes.success) fieldErrors.notes = notes.error.issues[0].message;
  if (!emails.ok) fieldErrors.emails = emails.error;
  if (!details.success || !notes.success || !emails.ok) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }

  const created = await createClient({ ...details.data, notes: notes.data, emails: emails.emails });
  if (created.result === "email-taken") {
    const several = created.emails.length > 1;
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: {
        emails: `${inWords(created.emails)} ${several ? "already belong to other clients" : TAKEN}. An address can be on one client only.`,
      },
    };
  }

  // Waited for, so the panel can say which addresses got their email.
  const deliveries = await Promise.all(
    created.emails.map((email) => sendClientLink(created.id, email, { by: "desk" })),
  );

  refreshAdminData();
  return {
    status: "success",
    id: created.id,
    companyName: created.companyName,
    links: summariseDeliveries(deliveries),
    linked: created.linked,
  };
}

export async function saveClientDetails(id: string, formData: FormData): Promise<ClientFormState> {
  await requireAdmin();
  const parsed = readDetails(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  if ((await updateClient(id, parsed.data)) === "not-found") return { error: GONE };
  refreshAdminData();
  return { success: "Saved." };
}

export async function saveClientNotes(id: string, formData: FormData): Promise<ClientFormState> {
  await requireAdmin();
  const parsed = clientNotesSchema.safeParse(field(formData, "notes"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  if ((await setClientNotes(id, parsed.data)) === "not-found") return { error: GONE };
  refreshAdminData();
  return { success: "Saved." };
}

/**
 * Adds an address to a client. An account that has no password yet gets its invitation at the
 * new address too. One that has a password is not emailed: a reset link would let the new
 * address change the password everyone else on the account uses, so that is left to "Send link".
 */
export async function addClientAddress(id: string, formData: FormData): Promise<ClientFormState> {
  await requireAdmin();
  const parsed = clientEmailSchema.safeParse(field(formData, "email"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const email = parsed.data;

  const outcome = await addClientEmail(id, email);
  switch (outcome.result) {
    case "not-found":
      return { error: GONE };
    case "duplicate":
      return { error: `${email} is already one of this client's addresses.` };
    case "taken":
      return { error: `${email} ${TAKEN}. An address can be on one client only.` };
    case "limit":
      return { error: `A client can have up to ${MAX_CLIENT_EMAILS} addresses. Remove one first.` };
  }

  let note: string;
  if (outcome.disabled) {
    note = "The client is switched off, so nothing was emailed.";
  } else if (outcome.hasPassword) {
    note = `They can sign in with the account's password and will get every email about the client's requests. To let them choose a new password, use "Send link" beside the address.`;
  } else {
    note = summariseDeliveries([await sendClientLink(id, email, { by: "desk" })]).text;
  }

  refreshAdminData();
  return { success: `Added ${email}. ${note}${linkedNote(outcome.linked)}` };
}

/** Takes an address off a client. Whoever signed in with it is signed out. */
export async function removeClientAddress(id: string, emailId: string): Promise<ClientFormState> {
  await requireAdmin();
  const outcome = await removeClientEmail(id, emailId);
  if (outcome.result === "not-found") return { error: "That address is no longer on this client." };
  if (outcome.result === "last") {
    return { error: "A client needs at least one address. Add another before removing this one." };
  }

  refreshAdminData();
  return {
    success: `Removed ${outcome.email}. It can no longer sign in and gets no more emails.${outcome.promoted ? ` ${outcome.promoted} is the primary address now.` : ""}`,
  };
}

/** Makes an address the client's primary: shown first and filled into new requests. */
export async function makeClientAddressPrimary(id: string, emailId: string): Promise<ClientFormState> {
  await requireAdmin();
  const outcome = await setPrimaryClientEmail(id, emailId);
  if (outcome.result === "not-found") return { error: "That address is no longer on this client." };
  if (outcome.result === "unchanged") return { success: "Nothing to change." };

  refreshAdminData();
  return { success: `${outcome.email} is the primary address now.` };
}

/**
 * Emails the client their portal link again: to one address, or to all of them when `emailId`
 * is null. An account without a password gets the invitation, one with a password a reset link.
 */
export async function resendClientLink(id: string, emailId: string | null): Promise<ClientFormState> {
  await requireAdmin();
  if (!isClientId(id) || (emailId !== null && !isClientId(emailId))) return { error: GONE };

  const client = await db().client.findUnique({
    where: { id },
    select: {
      disabledAt: true,
      emails: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, email: true } },
    },
  });
  if (!client) return { error: GONE };
  if (client.disabledAt) return { error: "This client is switched off. Switch it back on to send a link." };

  const targets = emailId ? client.emails.filter((address) => address.id === emailId) : client.emails;
  if (targets.length === 0) return { error: "That address is no longer on this client." };

  const summary = summariseDeliveries(
    await Promise.all(targets.map((address) => sendClientLink(id, address.email, { by: "desk" }))),
  );
  // The page shows when the invitation last went out.
  refreshAdminData();
  return summary.delivered ? { success: summary.text } : { error: summary.text };
}

/**
 * Switches a client's portal account off, or back on. Switched off, it is signed out at once
 * and cannot sign in; its requests and the emails about them carry on.
 */
export async function switchClientAccess(id: string, enabled: boolean): Promise<ClientFormState> {
  await requireAdmin();
  if (typeof enabled !== "boolean") return { error: GONE };

  if ((await setClientAccess(id, enabled)) === "not-found") return { error: GONE };
  refreshAdminData();
  return {
    success: enabled
      ? "Switched back on. They can sign in to the portal again."
      : "Switched off and signed out everywhere. Their requests, and the emails about them, carry on.",
  };
}
