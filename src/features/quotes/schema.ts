import { z } from "zod";
import type { FleetConfig } from "@/config/fleet";
import { MATERIAL_IDS } from "@/config/materials";
import { isRegion } from "@/data/india-locations";
import { isPromoCode, normalisePromoCode } from "@/features/team/promo-code";
import { dateInIndia, isIsoDate } from "@/lib/dates";
import { formatKg } from "@/lib/format";
import { normaliseIndianMobile } from "@/lib/phone";

/** How far ahead a pickup or a delivery can be asked for. */
const MAX_DAYS_AHEAD = 365;

/** Longest text about what a dedicated booking carries. */
export const MAX_LOAD_DESCRIPTION = 200;

/**
 * Every field a quote form can have, in the order focus looks for the first mistake. A form
 * shows the ones it needs: the website and the portal ask for both dates and the weight; the
 * desk asks for the delivery date, and for a dedicated booking swaps the weight for
 * `loadDescription`. A field a form leaves out arrives empty.
 */
export const QUOTE_FIELDS = [
  "originState",
  "originCity",
  "destinationState",
  "destinationCity",
  "pickupDate",
  "deliveryDate",
  "material",
  "quantityKg",
  "loadDescription",
  "notes",
  "contactName",
  "companyName",
  "phone",
  "email",
  "promoCode",
] as const;

export type QuoteField = (typeof QUOTE_FIELDS)[number];

/** Raw form values, exactly as typed. */
export type QuoteFormValues = Record<QuoteField, string>;

export type QuoteFieldErrors = Partial<Record<QuoteField, string>>;

export const EMPTY_QUOTE_FORM: QuoteFormValues = {
  originState: "",
  originCity: "",
  destinationState: "",
  destinationCity: "",
  pickupDate: "",
  deliveryDate: "",
  material: "CHILLED",
  quantityKg: "",
  loadDescription: "",
  notes: "",
  contactName: "",
  companyName: "",
  phone: "",
  email: "",
  promoCode: "",
};

const state = (message: string) => z.string().refine(isRegion, message);

const city = (message: string) =>
  z
    .string()
    .trim()
    .min(2, message)
    .max(80, "Keep the city name under 80 characters")
    .regex(/^[\p{L}\p{M}0-9 .,'()&/-]+$/u, "Use only letters, numbers and basic punctuation");

const email = z.email();

/** The quote form's fields from a submission, each as typed (empty when missing). */
export function readQuoteForm(formData: FormData): QuoteFormValues {
  const values = {} as QuoteFormValues;
  for (const field of QUOTE_FIELDS) {
    const value = formData.get(field);
    values[field] = typeof value === "string" ? value : "";
  }
  return values;
}

/** Reads the weight field, tolerating "12,500" and "12 500". Returns null if it is not a whole number. */
export function parseQuantityKg(raw: string): number | null {
  const digits = raw.replace(/[,\s]/g, "");
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
}

/** Shown on the delivery date when it falls before the pickup date. */
export const DELIVERY_BEFORE_PICKUP = "Delivery date cannot be before the pickup date";

/**
 * The one rule the two dates share: a load cannot be delivered before it is picked up. Returns
 * the message to show on the delivery date, or null when the dates agree. Both are
 * "YYYY-MM-DD"; a date that is missing, empty or half typed has nothing to disagree with.
 * The forms call this to mark the right field as the dates are typed; the schema and the
 * panel's saves apply the same rule on the server.
 */
export function dateOrderError(
  pickupDate: string | null | undefined,
  deliveryDate: string | null | undefined,
): string | null {
  if (!pickupDate || !deliveryDate) return null;
  if (!isIsoDate(pickupDate) || !isIsoDate(deliveryDate)) return null;
  return deliveryDate < pickupDate ? DELIVERY_BEFORE_PICKUP : null;
}

/** An optional calendar day: today (in India) at the earliest, a year out at the latest. */
function calendarDate(name: "Pickup" | "Delivery") {
  return z
    .string()
    .trim()
    .refine((value) => value === "" || isIsoDate(value), "Enter a valid date")
    .refine((value) => value === "" || value >= dateInIndia(), `${name} date cannot be in the past`)
    .refine(
      (value) => value === "" || value <= dateInIndia(MAX_DAYS_AHEAD),
      `${name} date must be within the next 12 months`,
    )
    .transform((value) => (value === "" ? undefined : value));
}

type WeightLimits = Pick<FleetConfig, "minQuantityKg" | "maxQuantityKg">;

function weight(limits: WeightLimits) {
  return z.string().transform((raw, ctx) => {
    const quantity = parseQuantityKg(raw);
    if (quantity === null) {
      ctx.issues.push({ code: "custom", message: "Enter the weight in kilograms", input: raw });
      return z.NEVER;
    }
    if (quantity < limits.minQuantityKg || quantity > limits.maxQuantityKg) {
      ctx.issues.push({
        code: "custom",
        message: `Enter a weight between ${formatKg(limits.minQuantityKg)} and ${formatKg(limits.maxQuantityKg)}`,
        input: raw,
      });
      return z.NEVER;
    }
    return quantity;
  });
}

/**
 * A field this kind of request does not have (the weight of a dedicated booking, the load
 * details of any other). Whatever arrives, say a weight typed before "Dedicated" was switched
 * on, is dropped rather than checked or stored.
 */
const unused = z
  .string()
  .optional()
  .transform((): undefined => undefined);

/** What a dedicated booking carries, in a few words on one line. */
const loadDescription = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(z.string().max(MAX_LOAD_DESCRIPTION, `Keep the load details under ${MAX_LOAD_DESCRIPTION} characters`))
  .transform((value) => (value === "" ? undefined : value));

/** The fields every request has, whichever form it came from. */
function sharedFields() {
  return {
    originState: state("Select the loading state"),
    originCity: city("Enter the loading city or town"),
    destinationState: state("Select the unloading state"),
    destinationCity: city("Enter the unloading city or town"),

    // Both optional. Neither may be in the past, and delivery cannot come before pickup
    // (checked across the two below).
    pickupDate: calendarDate("Pickup"),
    deliveryDate: calendarDate("Delivery"),

    material: z.enum(MATERIAL_IDS, { error: "Choose a temperature band" }),

    notes: z
      .string()
      // Browsers submit textarea line breaks as CRLF; store plain newlines.
      .transform((value) => value.replace(/\r\n?/g, "\n").trim())
      .pipe(z.string().max(1000, "Keep the notes under 1,000 characters"))
      .transform((value) => (value === "" ? undefined : value)),

    contactName: z
      .string()
      .trim()
      .min(2, "Enter your name")
      .max(80, "Keep the name under 80 characters"),

    companyName: z
      .string()
      .trim()
      .max(100, "Keep the company name under 100 characters")
      .transform((value) => (value === "" ? undefined : value)),

    phone: z.string().transform((raw, ctx) => {
      const normalised = normaliseIndianMobile(raw);
      if (!normalised) {
        ctx.issues.push({
          code: "custom",
          message: "Enter a 10-digit Indian mobile number",
          input: raw,
        });
        return z.NEVER;
      }
      return normalised;
    }),

    // Required: the confirmation, and later the trip's tracking link, are sent by email.
    email: z
      .string()
      .trim()
      .min(1, "Enter your email address")
      .max(254, "Keep the email under 254 characters")
      .refine((value) => email.safeParse(value).success, "Enter a valid email address")
      .transform((value) => value.toLowerCase()),

    // Only the shape is checked here. Whether a team member has the code is checked on the
    // server, which then credits the request to them.
    promoCode: z
      .string()
      .transform(normalisePromoCode)
      .refine((value) => value === "" || isPromoCode(value), "Promo codes are 4 or 5 letters or digits")
      .transform((value) => (value === "" ? undefined : value)),
  };
}

/** True unless both dates are there and delivery comes before pickup. */
function datesInOrder(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return true;
  const { pickupDate, deliveryDate } = value as { pickupDate?: unknown; deliveryDate?: unknown };
  return (
    dateOrderError(
      typeof pickupDate === "string" ? pickupDate : null,
      typeof deliveryDate === "string" ? deliveryDate : null,
    ) === null
  );
}

/**
 * Reported on the delivery date. `when` keeps the check running while other fields are still
 * wrong: by default a rule across fields waits until every field passes on its own, and the
 * customer would only hear about the dates after fixing everything else.
 */
const DATE_ORDER = { path: ["deliveryDate"], error: DELIVERY_BEFORE_PICKUP, when: () => true };

/** A request with a weight: every request except a dedicated booking. */
function weighedSchema(limits: WeightLimits) {
  return z
    .object({ ...sharedFields(), quantityKg: weight(limits), loadDescription: unused })
    .refine(datesInOrder, DATE_ORDER);
}

/** A dedicated booking: whole trucks, so no weight; a few words about the load instead. */
function dedicatedSchema() {
  return z.object({ ...sharedFields(), quantityKg: unused, loadDescription }).refine(datesInOrder, DATE_ORDER);
}

export type QuoteSchemaOptions = {
  /**
   * A dedicated booking, which only the desk can make: the weight is not asked for (and
   * ignored if sent) and `loadDescription` is read instead. That it needs a registered client
   * is checked where the client is known, in the desk's create action.
   */
  dedicated?: boolean;
};

/**
 * The quote form's validation, shared by the browser and the server. Built per request
 * because the weight limits are editable.
 */
export function createQuoteRequestSchema(
  limits: WeightLimits,
  options?: { dedicated?: false },
): ReturnType<typeof weighedSchema>;
export function createQuoteRequestSchema(
  limits: WeightLimits,
  options: { dedicated: true },
): ReturnType<typeof dedicatedSchema>;
export function createQuoteRequestSchema(
  limits: WeightLimits,
  options: QuoteSchemaOptions,
): ReturnType<typeof weighedSchema> | ReturnType<typeof dedicatedSchema>;
export function createQuoteRequestSchema(limits: WeightLimits, { dedicated = false }: QuoteSchemaOptions = {}) {
  return dedicated ? dedicatedSchema() : weighedSchema(limits);
}

/** Shown when no team member that can still sign in has the code. */
export const UNKNOWN_PROMO_CODE = "We do not recognise this code. Check it, or leave it empty";

/**
 * What the desk's "New request" form sends beside the quote form's own fields: which
 * registered client the request is for (a client's id, or empty for a walk-in or caller),
 * the Dedicated switch and the "email the customer" tick box (both "on" when set).
 */
export const CLIENT_FIELD = "clientId";
export const DEDICATED_FIELD = "dedicated";
export const EMAIL_CUSTOMER_FIELD = "emailCustomer";

/** Shown on the client picker when Dedicated is on and no client is chosen. */
export const CHOOSE_CLIENT_FIRST = "Choose the client first";

export type QuoteRequestSchema = ReturnType<typeof weighedSchema>;

/** A validated, normalised quote request with a weight (the website, the portal, the desk). */
export type QuoteRequestInput = z.infer<QuoteRequestSchema>;

/** A validated dedicated booking: `quantityKg` is undefined, `loadDescription` optional. */
export type DedicatedRequestInput = z.infer<ReturnType<typeof dedicatedSchema>>;

/** Either kind, as the desk's create action reads it before it knows which. */
export type AnyQuoteRequestInput = QuoteRequestInput | DedicatedRequestInput;

/** First validation message per field, ready to show next to the inputs. */
export function toFieldErrors(error: z.ZodError): QuoteFieldErrors {
  const errors: QuoteFieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path[0] as QuoteField | undefined;
    if (field && !(field in errors)) errors[field] = issue.message;
  }
  return errors;
}
