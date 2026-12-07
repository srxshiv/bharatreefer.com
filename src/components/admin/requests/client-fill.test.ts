import { describe, expect, it } from "vitest";
import type { ClientOption } from "@/features/clients/types";
import { EMPTY_QUOTE_FORM, type QuoteFormValues } from "@/features/quotes/schema";
import { clientContact, clientWithEmail, fillFromClient } from "./client-fill";

const acme: ClientOption = {
  id: "c1",
  companyName: "Acme Foods Pvt Ltd",
  contactName: "Rahul Verma",
  phone: "+919871094268",
  emails: ["rahul@acme.in", "accounts@acme.in"],
};

const zenith: ClientOption = {
  id: "c2",
  companyName: "Zenith Dairy",
  contactName: "Meera Nair",
  phone: "+919820012345",
  emails: ["meera@zenith.in"],
};

const form = (values: Partial<QuoteFormValues> = {}): QuoteFormValues => ({ ...EMPTY_QUOTE_FORM, ...values });

describe("clientContact", () => {
  it("gives the mobile as it is typed and the primary address", () => {
    expect(clientContact(acme)).toEqual({
      contactName: "Rahul Verma",
      companyName: "Acme Foods Pvt Ltd",
      phone: "98710 94268",
      email: "rahul@acme.in",
    });
  });

  it("leaves a number it does not recognise as it is, and copes with no address", () => {
    expect(clientContact({ ...acme, phone: "+442071234567", emails: [] })).toMatchObject({
      phone: "+442071234567",
      email: "",
    });
  });
});

describe("fillFromClient", () => {
  it("fills the four contact fields of an empty form", () => {
    const { values, filled } = fillFromClient(form(), {}, acme);
    expect(values).toMatchObject({
      contactName: "Rahul Verma",
      companyName: "Acme Foods Pvt Ltd",
      phone: "98710 94268",
      email: "rahul@acme.in",
    });
    expect(filled).toEqual({
      contactName: "Rahul Verma",
      companyName: "Acme Foods Pvt Ltd",
      phone: "98710 94268",
      email: "rahul@acme.in",
    });
  });

  it("touches nothing but the contact fields", () => {
    const start = form({ originCity: "Ludhiana", quantityKg: "4,000", promoCode: "PRIYA", notes: "Ice cream" });
    const { values } = fillFromClient(start, {}, acme);
    expect(values).toMatchObject({ originCity: "Ludhiana", quantityKg: "4,000", promoCode: "PRIYA", notes: "Ice cream" });
    // The values it was given are not changed.
    expect(start.contactName).toBe("");
  });

  it("keeps what the team member typed, and fills only the empty fields", () => {
    const start = form({ contactName: "Sunil (night shift)", phone: "90000 11111" });
    const { values, filled } = fillFromClient(start, {}, acme);
    expect(values).toMatchObject({
      contactName: "Sunil (night shift)",
      phone: "90000 11111",
      companyName: "Acme Foods Pvt Ltd",
      email: "rahul@acme.in",
    });
    // Only the fields it filled are remembered as its own.
    expect(filled).toEqual({ companyName: "Acme Foods Pvt Ltd", email: "rahul@acme.in" });
  });

  it("treats a field holding only spaces as empty", () => {
    const { values } = fillFromClient(form({ contactName: "   " }), {}, acme);
    expect(values.contactName).toBe("Rahul Verma");
  });

  it("replaces what the previous client filled when another client is chosen", () => {
    const first = fillFromClient(form(), {}, acme);
    const second = fillFromClient(first.values, first.filled, zenith);
    expect(second.values).toMatchObject({
      contactName: "Meera Nair",
      companyName: "Zenith Dairy",
      phone: "98200 12345",
      email: "meera@zenith.in",
    });
  });

  it("keeps a field the team member changed after it was filled, when another client is chosen", () => {
    const first = fillFromClient(form(), {}, acme);
    const edited = { ...first.values, contactName: "Rahul's assistant" };
    const second = fillFromClient(edited, first.filled, zenith);
    expect(second.values.contactName).toBe("Rahul's assistant");
    expect(second.values.companyName).toBe("Zenith Dairy");
    expect(second.filled.contactName).toBeUndefined();
  });

  it("fills a field again once the team member has emptied it", () => {
    const first = fillFromClient(form(), {}, acme);
    const emptied = { ...first.values, email: "" };
    const second = fillFromClient(emptied, first.filled, zenith);
    expect(second.values.email).toBe("meera@zenith.in");
  });

  it("empties the fields it filled when the client is cleared, and keeps the edited ones", () => {
    const first = fillFromClient(form({ originCity: "Ludhiana" }), {}, acme);
    const edited = { ...first.values, phone: "90000 11111" };
    const cleared = fillFromClient(edited, first.filled, null);
    expect(cleared.values).toMatchObject({
      contactName: "",
      companyName: "",
      email: "",
      phone: "90000 11111",
      originCity: "Ludhiana",
    });
    expect(cleared.filled).toEqual({});
  });

  it("leaves a form nobody filled alone when the client is cleared", () => {
    const start = form({ contactName: "Walk-in customer", email: "someone@example.com" });
    const cleared = fillFromClient(start, {}, null);
    expect(cleared.values).toEqual(start);
  });

  it("gives back the same details when the same client is chosen twice", () => {
    const first = fillFromClient(form(), {}, acme);
    const again = fillFromClient(first.values, first.filled, acme);
    expect(again).toEqual(first);
  });
});

describe("clientWithEmail", () => {
  it("finds the client by any of their addresses, however it is typed", () => {
    expect(clientWithEmail([acme, zenith], "accounts@acme.in")).toBe(acme);
    expect(clientWithEmail([acme, zenith], "  Meera@Zenith.in ")).toBe(zenith);
  });

  it("is null for an address nobody registered, and for none at all", () => {
    expect(clientWithEmail([acme, zenith], "someone@example.com")).toBeNull();
    expect(clientWithEmail([acme, zenith], "")).toBeNull();
    expect(clientWithEmail([], "rahul@acme.in")).toBeNull();
  });

  it("does not match part of an address", () => {
    expect(clientWithEmail([acme], "rahul@acme")).toBeNull();
  });
});
