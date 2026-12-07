import { describe, expect, it } from "vitest";
import { DEFAULT_FLEET } from "@/config/fleet";
import { dateInIndia } from "@/lib/dates";
import {
  DELIVERY_BEFORE_PICKUP,
  EMPTY_QUOTE_FORM,
  MAX_LOAD_DESCRIPTION,
  QUOTE_FIELDS,
  createQuoteRequestSchema,
  dateOrderError,
  parseQuantityKg,
  readQuoteForm,
  toFieldErrors,
  type QuoteFormValues,
} from "./schema";

const quoteRequestSchema = createQuoteRequestSchema(DEFAULT_FLEET);
const dedicatedSchema = createQuoteRequestSchema(DEFAULT_FLEET, { dedicated: true });

const valid: QuoteFormValues = {
  originState: "Punjab",
  originCity: "Ludhiana",
  destinationState: "Maharashtra",
  destinationCity: "Mumbai",
  material: "FROZEN",
  quantityKg: "12,500",
  loadDescription: "",
  contactName: "  Asha Verma ",
  companyName: " Verma Fresh Foods ",
  phone: "+91 98710 94268",
  email: "Asha@Example.com",
  pickupDate: "",
  deliveryDate: "",
  notes: "",
  promoCode: "",
};

function errorsFor(overrides: Partial<QuoteFormValues>) {
  const result = quoteRequestSchema.safeParse({ ...valid, ...overrides });
  return result.success ? {} : toFieldErrors(result.error);
}

function dedicatedErrorsFor(overrides: Partial<QuoteFormValues>) {
  const result = dedicatedSchema.safeParse({ ...valid, quantityKg: "", ...overrides });
  return result.success ? {} : toFieldErrors(result.error);
}

describe("quoteRequestSchema", () => {
  it("normalises a valid request", () => {
    expect(quoteRequestSchema.parse(valid)).toEqual({
      originState: "Punjab",
      originCity: "Ludhiana",
      destinationState: "Maharashtra",
      destinationCity: "Mumbai",
      material: "FROZEN",
      quantityKg: 12_500,
      contactName: "Asha Verma",
      companyName: "Verma Fresh Foods",
      phone: "+919871094268",
      email: "asha@example.com",
      pickupDate: undefined,
      deliveryDate: undefined,
      notes: undefined,
    });
  });

  it("treats the company as optional and keeps it short", () => {
    expect(quoteRequestSchema.parse({ ...valid, companyName: "  " }).companyName).toBeUndefined();
    expect(errorsFor({ companyName: "x".repeat(101) }).companyName).toBe("Keep the company name under 100 characters");
  });

  it("treats both dates and the notes as optional", () => {
    const parsed = quoteRequestSchema.parse({ ...valid, pickupDate: "", deliveryDate: " ", notes: " " });
    expect(parsed.pickupDate).toBeUndefined();
    expect(parsed.deliveryDate).toBeUndefined();
    expect(parsed.notes).toBeUndefined();
  });

  it("reports every missing field on an empty form", () => {
    const result = quoteRequestSchema.safeParse(EMPTY_QUOTE_FORM);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(Object.keys(toFieldErrors(result.error)).sort()).toEqual([
      "contactName",
      "destinationCity",
      "destinationState",
      "email",
      "originCity",
      "originState",
      "phone",
      "quantityKg",
    ]);
  });

  it("only accepts known states and temperature bands", () => {
    expect(errorsFor({ originState: "Atlantis" }).originState).toBe("Select the loading state");
    expect(errorsFor({ material: "LUKEWARM" }).material).toBe("Choose a temperature band");
  });

  it("accepts towns that are not in the suggestion list", () => {
    expect(errorsFor({ originCity: "Kotkapura", destinationCity: "Vasai-Virar (E)" })).toEqual({});
  });

  it("rejects markup in the city fields", () => {
    expect(errorsFor({ originCity: "<script>" }).originCity).toBeDefined();
  });

  it("reads the weight limits from the fleet settings", () => {
    const narrow = createQuoteRequestSchema({ minQuantityKg: 500, maxQuantityKg: 2000 });
    const result = narrow.safeParse({ ...valid, quantityKg: "100" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(toFieldErrors(result.error).quantityKg).toBe("Enter a weight between 500 kg and 2,000 kg");
    }
    expect(narrow.safeParse({ ...valid, quantityKg: "1,500" }).success).toBe(true);
  });

  it("keeps the weight inside the accepted range", () => {
    expect(errorsFor({ quantityKg: "9" }).quantityKg).toBe(
      "Enter a weight between 10 kg and 50,000 kg",
    );
    expect(errorsFor({ quantityKg: "50001" }).quantityKg).toBeDefined();
    expect(errorsFor({ quantityKg: "12.5" }).quantityKg).toBe("Enter the weight in kilograms");
    expect(errorsFor({ quantityKg: "ten" }).quantityKg).toBe("Enter the weight in kilograms");
    expect(errorsFor({ quantityKg: "10" })).toEqual({});
    expect(errorsFor({ quantityKg: "50000" })).toEqual({});
  });

  it("validates the phone number and email", () => {
    expect(errorsFor({ phone: "12345" }).phone).toBe("Enter a 10-digit Indian mobile number");
    expect(errorsFor({ email: "not-an-email" }).email).toBe("Enter a valid email address");
    expect(errorsFor({ email: "  " }).email).toBe("Enter your email address");
  });

  it("accepts a pickup date from today up to a year ahead", () => {
    expect(errorsFor({ pickupDate: dateInIndia() })).toEqual({});
    expect(errorsFor({ pickupDate: dateInIndia(30) })).toEqual({});
    expect(errorsFor({ pickupDate: dateInIndia(-1) }).pickupDate).toBe(
      "Pickup date cannot be in the past",
    );
    expect(errorsFor({ pickupDate: dateInIndia(400) }).pickupDate).toBeDefined();
    expect(errorsFor({ pickupDate: "2026-02-30" }).pickupDate).toBe("Enter a valid date");
    expect(errorsFor({ pickupDate: "tomorrow" }).pickupDate).toBe("Enter a valid date");
  });

  it("holds the delivery date to the same limits", () => {
    expect(errorsFor({ deliveryDate: dateInIndia() })).toEqual({});
    expect(errorsFor({ deliveryDate: dateInIndia(30) })).toEqual({});
    expect(errorsFor({ deliveryDate: dateInIndia(-1) }).deliveryDate).toBe("Delivery date cannot be in the past");
    expect(errorsFor({ deliveryDate: dateInIndia(400) }).deliveryDate).toBe(
      "Delivery date must be within the next 12 months",
    );
    expect(errorsFor({ deliveryDate: "2026-02-30" }).deliveryDate).toBe("Enter a valid date");
    expect(quoteRequestSchema.parse({ ...valid, deliveryDate: dateInIndia(3) }).deliveryDate).toBe(dateInIndia(3));
  });

  it("stores notes with plain line breaks", () => {
    const parsed = quoteRequestSchema.parse({ ...valid, notes: " line one\r\nline two\r\n" });
    expect(parsed.notes).toBe("line one\nline two");
  });

  it("caps the notes length", () => {
    expect(errorsFor({ notes: "x".repeat(1001) }).notes).toBeDefined();
    expect(errorsFor({ notes: "x".repeat(1000) })).toEqual({});
  });

  it("drops load details, which only a dedicated booking has", () => {
    const parsed = quoteRequestSchema.parse({ ...valid, loadDescription: "32 ft, 14 pallets" });
    expect(parsed.loadDescription).toBeUndefined();
    expect(parsed.quantityKg).toBe(12_500);
    // Even text that a dedicated booking would refuse: the field is not this form's.
    expect(errorsFor({ loadDescription: "x".repeat(500) })).toEqual({});
  });
});

describe("pickup and delivery together", () => {
  it("accepts either date alone, or both in order", () => {
    expect(errorsFor({ pickupDate: dateInIndia(2) })).toEqual({});
    expect(errorsFor({ deliveryDate: dateInIndia(2) })).toEqual({});
    expect(errorsFor({ pickupDate: dateInIndia(2), deliveryDate: dateInIndia(5) })).toEqual({});
    // Picked up and delivered on the same day.
    expect(errorsFor({ pickupDate: dateInIndia(2), deliveryDate: dateInIndia(2) })).toEqual({});
  });

  it("refuses a delivery before the pickup, on the delivery date", () => {
    expect(errorsFor({ pickupDate: dateInIndia(5), deliveryDate: dateInIndia(2) })).toEqual({
      deliveryDate: DELIVERY_BEFORE_PICKUP,
    });
  });

  it("says so even while other fields are still wrong", () => {
    const result = quoteRequestSchema.safeParse({
      ...EMPTY_QUOTE_FORM,
      pickupDate: dateInIndia(5),
      deliveryDate: dateInIndia(2),
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const errors = toFieldErrors(result.error);
    expect(errors.deliveryDate).toBe(DELIVERY_BEFORE_PICKUP);
    expect(errors.contactName).toBe("Enter your name");
  });

  it("leaves a date that is wrong on its own to its own message", () => {
    const errors = errorsFor({ pickupDate: dateInIndia(5), deliveryDate: dateInIndia(-1) });
    expect(errors.deliveryDate).toBe("Delivery date cannot be in the past");
    expect(errorsFor({ pickupDate: "soon", deliveryDate: dateInIndia(2) })).toEqual({ pickupDate: "Enter a valid date" });
  });

  it("applies to a dedicated booking too", () => {
    expect(dedicatedErrorsFor({ pickupDate: dateInIndia(5), deliveryDate: dateInIndia(2) })).toEqual({
      deliveryDate: DELIVERY_BEFORE_PICKUP,
    });
  });
});

describe("dateOrderError", () => {
  it("is the message for the delivery date when it falls before the pickup", () => {
    expect(dateOrderError("2026-12-10", "2026-12-09")).toBe(DELIVERY_BEFORE_PICKUP);
  });

  it("is null when the dates agree", () => {
    expect(dateOrderError("2026-12-10", "2026-12-10")).toBeNull();
    expect(dateOrderError("2026-12-10", "2026-12-12")).toBeNull();
    // Across a year end, where comparing day or month alone would get it wrong.
    expect(dateOrderError("2026-12-31", "2027-01-01")).toBeNull();
  });

  it("has nothing to say until both dates are real ones", () => {
    expect(dateOrderError("", "2026-12-09")).toBeNull();
    expect(dateOrderError("2026-12-10", "")).toBeNull();
    expect(dateOrderError(null, "2026-12-09")).toBeNull();
    expect(dateOrderError("2026-12-10", undefined)).toBeNull();
    expect(dateOrderError("2026-12-1", "2026-12-09")).toBeNull();
    expect(dateOrderError("2026-12-10", "2026-02-30")).toBeNull();
  });
});

describe("a dedicated booking", () => {
  it("needs no weight, and stores none", () => {
    const parsed = dedicatedSchema.parse({ ...valid, quantityKg: "" });
    expect(parsed.quantityKg).toBeUndefined();
    expect(parsed.loadDescription).toBeUndefined();
    expect(parsed.contactName).toBe("Asha Verma");
  });

  it("ignores a weight typed before the booking was made dedicated", () => {
    expect(dedicatedSchema.parse(valid).quantityKg).toBeUndefined();
    expect(dedicatedErrorsFor({ quantityKg: "not a weight" })).toEqual({});
    expect(dedicatedErrorsFor({ quantityKg: "99999999" })).toEqual({});
  });

  it("takes a few words about the load, on one line", () => {
    const parsed = dedicatedSchema.parse({ ...valid, loadDescription: "  32 ft,\r\n 14 pallets   of ice cream " });
    expect(parsed.loadDescription).toBe("32 ft, 14 pallets of ice cream");
  });

  it("keeps the load details short", () => {
    expect(dedicatedErrorsFor({ loadDescription: "x".repeat(MAX_LOAD_DESCRIPTION) })).toEqual({});
    expect(dedicatedErrorsFor({ loadDescription: "x".repeat(MAX_LOAD_DESCRIPTION + 1) }).loadDescription).toBe(
      "Keep the load details under 200 characters",
    );
  });

  it("still needs the route and the customer", () => {
    const result = dedicatedSchema.safeParse(EMPTY_QUOTE_FORM);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(Object.keys(toFieldErrors(result.error)).sort()).toEqual([
      "contactName",
      "destinationCity",
      "destinationState",
      "email",
      "originCity",
      "originState",
      "phone",
    ]);
  });

  it("is chosen by a flag the form can flip", () => {
    for (const dedicated of [true, false]) {
      const schema = createQuoteRequestSchema(DEFAULT_FLEET, { dedicated });
      expect(schema.safeParse({ ...valid, quantityKg: "" }).success).toBe(dedicated);
    }
  });
});

describe("promo code", () => {
  it("is optional, and stored uppercase without spaces", () => {
    expect(quoteRequestSchema.parse(valid).promoCode).toBeUndefined();
    expect(quoteRequestSchema.parse({ ...valid, promoCode: " priya " }).promoCode).toBe("PRIYA");
  });

  it("must look like a code", () => {
    expect(errorsFor({ promoCode: "PR" }).promoCode).toMatch(/4 or 5 letters/);
    expect(errorsFor({ promoCode: "PRIYAS" }).promoCode).toMatch(/4 or 5 letters/);
    expect(errorsFor({ promoCode: "PR!Y" }).promoCode).toMatch(/4 or 5 letters/);
  });
});

describe("the form's fields", () => {
  it("start empty, one value per field", () => {
    expect(Object.keys(EMPTY_QUOTE_FORM).sort()).toEqual([...QUOTE_FIELDS].sort());
    expect(QUOTE_FIELDS).toContain("deliveryDate");
    expect(QUOTE_FIELDS).toContain("loadDescription");
  });

  it("are read from a submission, empty when a form leaves one out", () => {
    const formData = new FormData();
    formData.set("originCity", "Ludhiana");
    formData.set("deliveryDate", "2026-12-09");
    formData.set("loadDescription", "32 ft");
    // The desk's form has no pickup date; a file is not a value any field takes.
    formData.set("notes", new Blob(["x"]));

    const values = readQuoteForm(formData);
    expect(values.originCity).toBe("Ludhiana");
    expect(values.deliveryDate).toBe("2026-12-09");
    expect(values.loadDescription).toBe("32 ft");
    expect(values.pickupDate).toBe("");
    expect(values.notes).toBe("");
    expect(Object.keys(values).sort()).toEqual([...QUOTE_FIELDS].sort());
  });
});

describe("parseQuantityKg", () => {
  it("reads whole numbers with or without grouping", () => {
    expect(parseQuantityKg("900")).toBe(900);
    expect(parseQuantityKg("12,500")).toBe(12_500);
    expect(parseQuantityKg(" 12 500 ")).toBe(12_500);
  });

  it("returns null for anything else", () => {
    expect(parseQuantityKg("")).toBeNull();
    expect(parseQuantityKg("12.5")).toBeNull();
    expect(parseQuantityKg("-5")).toBeNull();
    expect(parseQuantityKg("1e3")).toBeNull();
  });
});
