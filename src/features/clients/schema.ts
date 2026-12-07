import { z } from "zod";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/password-policy";
import { normaliseIndianMobile } from "@/lib/phone";

// Validation shared by the desk's client forms, the portal's sign-up and the server. Kept free
// of server-only imports so the forms can check as the server will.

/** Most addresses one client can have. Each can sign in, and each gets every email. */
export const MAX_CLIENT_EMAILS = 10;

export const CLIENT_NOTES_MAX = 2000;

/** One address: trimmed, lowercased, checked. */
export const clientEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an email address.")
  .max(254, "Keep the email under 254 characters.")
  .pipe(z.email("Enter a valid email address."));

function mobile(message: string) {
  return z.string().transform((raw, ctx) => {
    const normalised = normaliseIndianMobile(raw);
    if (!normalised) {
      ctx.issues.push({ code: "custom", message, input: raw });
      return z.NEVER;
    }
    return normalised;
  });
}

/** A field that may be left empty, stored as null when it is. */
function optionalText(max: number, name: string) {
  return z
    .string()
    .trim()
    .max(max, `Keep the ${name} under ${max} characters.`)
    .transform((value) => (value === "" ? null : value));
}

/** Two digits for the state, the ten-character PAN, an entity number, "Z" and a check character. */
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** What the desk records about a client, apart from its addresses and its notes. */
export const clientDetailsSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(2, "Enter the company name.")
    .max(120, "Keep the company name under 120 characters."),
  contactName: z
    .string()
    .trim()
    .min(2, "Enter the contact person's name.")
    .max(80, "Keep the contact name under 80 characters."),
  phone: mobile("Enter a 10-digit Indian mobile number."),
  gstin: z
    .string()
    .transform((value) => value.replace(/\s+/g, "").toUpperCase())
    .refine((value) => value === "" || GSTIN.test(value), "A GSTIN has 15 characters, like 07AAACB1234C1Z5.")
    .transform((value) => (value === "" ? null : value)),
  address: optionalText(300, "address"),
  city: optionalText(80, "city"),
  state: optionalText(80, "state"),
});

export type ClientDetailsInput = z.infer<typeof clientDetailsSchema>;

export const CLIENT_DETAIL_FIELDS = ["companyName", "contactName", "phone", "gstin", "address", "city", "state"] as const;
export type ClientDetailField = (typeof CLIENT_DETAIL_FIELDS)[number];

/** The team's own notes about a client. Line breaks are kept; empty is stored as null. */
export const clientNotesSchema = z
  .string()
  // Browsers submit textarea line breaks as CRLF; store plain newlines.
  .transform((value) => value.replace(/\r\n?/g, "\n").trim())
  .pipe(z.string().max(CLIENT_NOTES_MAX, `Keep the notes under ${CLIENT_NOTES_MAX.toLocaleString("en-IN")} characters.`))
  .transform((value) => (value === "" ? null : value));

export type ClientEmailList = { ok: true; emails: string[] } | { ok: false; error: string };

/**
 * The addresses typed for a new client, in the order given: the first is the primary. Each
 * box may hold one address or several pasted together ("a@x.in, b@x.in"). Blanks and repeats
 * are dropped; one bad address refuses the lot, named so it can be fixed.
 */
export function parseClientEmails(raw: readonly string[]): ClientEmailList {
  const emails: string[] = [];
  for (const piece of raw.flatMap((value) => value.split(/[\s,;]+/))) {
    if (!piece) continue;
    const parsed = clientEmailSchema.safeParse(piece);
    if (!parsed.success) {
      const shown = piece.length > 60 ? `${piece.slice(0, 60)}…` : piece;
      return { ok: false, error: `"${shown}" is not a valid email address.` };
    }
    if (!emails.includes(parsed.data)) emails.push(parsed.data);
  }
  if (emails.length === 0) return { ok: false, error: "Enter at least one email address." };
  if (emails.length > MAX_CLIENT_EMAILS) {
    return { ok: false, error: `A client can have up to ${MAX_CLIENT_EMAILS} email addresses.` };
  }
  return { ok: true, emails };
}

/** What a business fills in to register itself for the portal. Worded for the person typing. */
export const registerClientSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(2, "Enter your company name")
    .max(120, "Keep the company name under 120 characters"),
  contactName: z.string().trim().min(2, "Enter your name").max(80, "Keep the name under 80 characters"),
  phone: mobile("Enter a 10-digit Indian mobile number"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Enter your email address")
    .max(254, "Keep the email under 254 characters")
    .pipe(z.email("Enter a valid email address")),
});

export type RegisterClientInput = z.infer<typeof registerClientSchema>;

export const REGISTER_FIELDS = ["companyName", "contactName", "phone", "email"] as const;
export type RegisterField = (typeof REGISTER_FIELDS)[number];

/** What a client may change about their own account in the portal. */
export const clientProfileSchema = z.object({
  contactName: z.string().trim().min(2, "Enter your name.").max(80, "Keep the name under 80 characters."),
  phone: mobile("Enter a 10-digit Indian mobile number."),
});

export type ClientProfileInput = z.infer<typeof clientProfileSchema>;

/** First validation message per field, ready to show next to the inputs. */
export function fieldErrorsOf<Field extends string>(error: z.ZodError): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0] as Field | undefined;
    if (field && !(field in errors)) errors[field] = issue.message;
  }
  return errors;
}

/**
 * What is wrong with a password someone is choosing, or null when it can be saved. The same
 * check runs in the browser before the form is sent and on the server when it arrives.
 */
export function newPasswordProblem(password: string, confirmation: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters for the password.`;
  if (password.length > PASSWORD_MAX_LENGTH) return `Keep the password under ${PASSWORD_MAX_LENGTH} characters.`;
  if (password !== confirmation) return "The two passwords do not match.";
  return null;
}
