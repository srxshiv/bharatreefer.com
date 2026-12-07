import { describe, expect, it } from "vitest";
import { matchesClientSearch, type SearchableClient } from "./search";

const client: SearchableClient = {
  companyName: "Himalaya Dairy Foods Pvt Ltd",
  contactName: "Asha Verma",
  phone: "+919871094268",
  city: "Ludhiana",
  state: "Punjab",
  emails: ["accounts@himalayadairy.in", "dispatch@himalayadairy.in"],
};

describe("matchesClientSearch", () => {
  it("matches everyone when nothing is typed", () => {
    expect(matchesClientSearch(client, "")).toBe(true);
    expect(matchesClientSearch(client, "   ")).toBe(true);
  });

  it("finds the company, the contact, the city and the state, whatever the case", () => {
    expect(matchesClientSearch(client, "himalaya")).toBe(true);
    expect(matchesClientSearch(client, "DAIRY foods")).toBe(true);
    expect(matchesClientSearch(client, "asha")).toBe(true);
    expect(matchesClientSearch(client, "ludhiana")).toBe(true);
    expect(matchesClientSearch(client, "punjab")).toBe(true);
  });

  it("finds any of the email addresses", () => {
    expect(matchesClientSearch(client, "accounts@himalayadairy.in")).toBe(true);
    expect(matchesClientSearch(client, "dispatch@")).toBe(true);
  });

  it("finds the mobile number however it is typed", () => {
    expect(matchesClientSearch(client, "9871094268")).toBe(true);
    expect(matchesClientSearch(client, "98710 94268")).toBe(true);
    expect(matchesClientSearch(client, "+91-98710")).toBe(true);
    expect(matchesClientSearch(client, "(98710)")).toBe(true);
    expect(matchesClientSearch(client, "11111")).toBe(false);
  });

  it("needs every word to be found", () => {
    expect(matchesClientSearch(client, "himalaya asha")).toBe(true);
    expect(matchesClientSearch(client, "himalaya priya")).toBe(false);
  });

  it("does not match on one or two digits of the number", () => {
    expect(matchesClientSearch(client, "98")).toBe(false);
  });

  it("copes with a client that has no city or state", () => {
    expect(matchesClientSearch({ ...client, city: null, state: null }, "ludhiana")).toBe(false);
    expect(matchesClientSearch({ ...client, city: null, state: null }, "asha")).toBe(true);
  });
});
