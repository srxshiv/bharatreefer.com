import { describe, expect, it } from "vitest";
import {
  MAX_CLIENT_EMAILS,
  clientDetailsSchema,
  clientEmailSchema,
  clientNotesSchema,
  clientProfileSchema,
  fieldErrorsOf,
  newPasswordProblem,
  parseClientEmails,
  registerClientSchema,
  type ClientDetailField,
  type RegisterField,
} from "./schema";

describe("clientEmailSchema", () => {
  it("trims and lowercases an address", () => {
    expect(clientEmailSchema.parse("  Accounts@HimalayaDairy.IN ")).toBe("accounts@himalayadairy.in");
  });

  it("refuses an empty, malformed or overlong address", () => {
    expect(clientEmailSchema.safeParse("   ").success).toBe(false);
    expect(clientEmailSchema.safeParse("accounts").success).toBe(false);
    expect(clientEmailSchema.safeParse("accounts@").success).toBe(false);
    expect(clientEmailSchema.safeParse("a b@x.in").success).toBe(false);
    expect(clientEmailSchema.safeParse(`${"a".repeat(250)}@x.in`).success).toBe(false);
  });

  it("says what is wrong in plain words", () => {
    const empty = clientEmailSchema.safeParse("");
    expect(empty.success ? "" : empty.error.issues[0].message).toBe("Enter an email address.");
    const bad = clientEmailSchema.safeParse("not-an-email");
    expect(bad.success ? "" : bad.error.issues[0].message).toBe("Enter a valid email address.");
  });
});

const details = {
  companyName: "  Himalaya Dairy Foods ",
  contactName: " Asha Verma ",
  phone: "098710 94268",
  gstin: "",
  address: "",
  city: "",
  state: "",
};

describe("clientDetailsSchema", () => {
  it("trims the text, normalises the mobile and stores empty fields as null", () => {
    expect(clientDetailsSchema.parse(details)).toEqual({
      companyName: "Himalaya Dairy Foods",
      contactName: "Asha Verma",
      phone: "+919871094268",
      gstin: null,
      address: null,
      city: null,
      state: null,
    });
  });

  it("keeps the optional fields when they are given", () => {
    const parsed = clientDetailsSchema.parse({
      ...details,
      gstin: " 07aaacb1234c1z5 ",
      address: " Plot 4, Focal Point ",
      city: "Ludhiana",
      state: "Punjab",
    });
    expect(parsed).toMatchObject({
      gstin: "07AAACB1234C1Z5",
      address: "Plot 4, Focal Point",
      city: "Ludhiana",
      state: "Punjab",
    });
  });

  it("refuses a GSTIN of the wrong shape", () => {
    for (const gstin of ["07AAACB1234C1Z", "07AAACB1234C1Y5", "AAAAACB1234C1Z5", "07AAACB1234C0Z5"]) {
      const parsed = clientDetailsSchema.safeParse({ ...details, gstin });
      expect(parsed.success, gstin).toBe(false);
    }
  });

  it("points at each field that is wrong", () => {
    const parsed = clientDetailsSchema.safeParse({ ...details, companyName: " ", contactName: "A", phone: "12345" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(fieldErrorsOf<ClientDetailField>(parsed.error)).toEqual({
      companyName: "Enter the company name.",
      contactName: "Enter the contact person's name.",
      phone: "Enter a 10-digit Indian mobile number.",
    });
  });

  it("refuses text that is too long", () => {
    expect(clientDetailsSchema.safeParse({ ...details, companyName: "a".repeat(121) }).success).toBe(false);
    expect(clientDetailsSchema.safeParse({ ...details, address: "a".repeat(301) }).success).toBe(false);
  });
});

describe("clientNotesSchema", () => {
  it("keeps line breaks as plain newlines and trims the ends", () => {
    expect(clientNotesSchema.parse("  Pays in 30 days.\r\nCall Asha first.  ")).toBe("Pays in 30 days.\nCall Asha first.");
  });

  it("stores empty notes as null", () => {
    expect(clientNotesSchema.parse("  \r\n ")).toBeNull();
  });

  it("refuses more than 2,000 characters", () => {
    expect(clientNotesSchema.safeParse("a".repeat(2000)).success).toBe(true);
    expect(clientNotesSchema.safeParse("a".repeat(2001)).success).toBe(false);
  });
});

describe("parseClientEmails", () => {
  it("keeps the order typed, so the first is the primary", () => {
    expect(parseClientEmails(["Accounts@x.in", "dispatch@x.in"])).toEqual({
      ok: true,
      emails: ["accounts@x.in", "dispatch@x.in"],
    });
  });

  it("drops blanks and repeats, whatever their case", () => {
    expect(parseClientEmails(["a@x.in", "", "  ", "A@X.in", "b@x.in"])).toEqual({ ok: true, emails: ["a@x.in", "b@x.in"] });
  });

  it("takes several addresses pasted into one box", () => {
    expect(parseClientEmails(["a@x.in, b@x.in; c@x.in\nd@x.in"])).toEqual({
      ok: true,
      emails: ["a@x.in", "b@x.in", "c@x.in", "d@x.in"],
    });
  });

  it("needs at least one address", () => {
    expect(parseClientEmails([])).toEqual({ ok: false, error: "Enter at least one email address." });
    expect(parseClientEmails(["", "  "])).toEqual({ ok: false, error: "Enter at least one email address." });
  });

  it("names the address that is wrong and refuses the lot", () => {
    expect(parseClientEmails(["a@x.in", "b@x"])).toEqual({ ok: false, error: '"b@x" is not a valid email address.' });
  });

  it("allows 10 addresses and no more", () => {
    const ten = Array.from({ length: MAX_CLIENT_EMAILS }, (_, index) => `person${index}@x.in`);
    expect(parseClientEmails(ten)).toEqual({ ok: true, emails: ten });
    expect(parseClientEmails([...ten, "one-more@x.in"])).toEqual({
      ok: false,
      error: "A client can have up to 10 email addresses.",
    });
  });
});

describe("registerClientSchema", () => {
  const form = { companyName: "Himalaya Dairy Foods", contactName: "Asha Verma", phone: "+91 98710 94268", email: " Asha@HimalayaDairy.in " };

  it("normalises what a business typed", () => {
    expect(registerClientSchema.parse(form)).toEqual({
      companyName: "Himalaya Dairy Foods",
      contactName: "Asha Verma",
      phone: "+919871094268",
      email: "asha@himalayadairy.in",
    });
  });

  it("points at each field that is wrong, in words for the person typing", () => {
    const parsed = registerClientSchema.safeParse({ companyName: "", contactName: "", phone: "", email: "" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(fieldErrorsOf<RegisterField>(parsed.error)).toEqual({
      companyName: "Enter your company name",
      contactName: "Enter your name",
      phone: "Enter a 10-digit Indian mobile number",
      email: "Enter your email address",
    });
  });

  it("refuses a landline, a foreign number and a bad address", () => {
    expect(registerClientSchema.safeParse({ ...form, phone: "011 2345 6789" }).success).toBe(false);
    expect(registerClientSchema.safeParse({ ...form, phone: "+1 415 555 0100" }).success).toBe(false);
    expect(registerClientSchema.safeParse({ ...form, email: "asha@" }).success).toBe(false);
  });
});

describe("clientProfileSchema", () => {
  it("takes the contact person and a mobile number", () => {
    expect(clientProfileSchema.parse({ contactName: " Asha Verma ", phone: "9871094268" })).toEqual({
      contactName: "Asha Verma",
      phone: "+919871094268",
    });
  });

  it("refuses an empty name or a bad number", () => {
    expect(clientProfileSchema.safeParse({ contactName: "", phone: "9871094268" }).success).toBe(false);
    expect(clientProfileSchema.safeParse({ contactName: "Asha", phone: "98710" }).success).toBe(false);
  });
});

describe("newPasswordProblem", () => {
  it("accepts a password of 8 to 128 characters typed the same twice", () => {
    expect(newPasswordProblem("coldchain", "coldchain")).toBeNull();
    expect(newPasswordProblem("a".repeat(8), "a".repeat(8))).toBeNull();
    expect(newPasswordProblem("a".repeat(128), "a".repeat(128))).toBeNull();
  });

  it("says when it is too short or too long", () => {
    expect(newPasswordProblem("short", "short")).toBe("Use at least 8 characters for the password.");
    expect(newPasswordProblem("a".repeat(129), "a".repeat(129))).toBe("Keep the password under 128 characters.");
  });

  it("says when the two do not match", () => {
    expect(newPasswordProblem("coldchain", "coldchain ")).toBe("The two passwords do not match.");
  });
});
