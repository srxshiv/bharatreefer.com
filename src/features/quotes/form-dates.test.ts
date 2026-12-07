import { describe, expect, it } from "vitest";
import { syncDateOrderError } from "./form-dates";
import { DELIVERY_BEFORE_PICKUP, type QuoteFieldErrors } from "./schema";

describe("syncDateOrderError", () => {
  it("marks the delivery date the moment it falls before the pickup date", () => {
    expect(syncDateOrderError({}, { pickupDate: "2026-12-12", deliveryDate: "2026-12-10" })).toEqual({
      deliveryDate: DELIVERY_BEFORE_PICKUP,
    });
  });

  it("keeps the other fields' errors when it adds the mark", () => {
    const errors: QuoteFieldErrors = { phone: "Enter a 10-digit Indian mobile number" };
    expect(syncDateOrderError(errors, { pickupDate: "2026-12-12", deliveryDate: "2026-12-10" })).toEqual({
      phone: "Enter a 10-digit Indian mobile number",
      deliveryDate: DELIVERY_BEFORE_PICKUP,
    });
    // The object it was given is not changed.
    expect(errors).toEqual({ phone: "Enter a 10-digit Indian mobile number" });
  });

  it("clears the mark once the dates agree again, whichever date was changed", () => {
    const errors: QuoteFieldErrors = { deliveryDate: DELIVERY_BEFORE_PICKUP, originCity: "Enter the loading city or town" };
    expect(syncDateOrderError(errors, { pickupDate: "2026-12-09", deliveryDate: "2026-12-10" })).toEqual({
      originCity: "Enter the loading city or town",
    });
  });

  it("clears the mark when one of the dates is emptied", () => {
    const errors: QuoteFieldErrors = { deliveryDate: DELIVERY_BEFORE_PICKUP };
    expect(syncDateOrderError(errors, { pickupDate: "", deliveryDate: "2026-12-10" })).toEqual({});
    expect(syncDateOrderError(errors, { pickupDate: "2026-12-12", deliveryDate: "" })).toEqual({});
  });

  it("accepts delivery on the pickup day", () => {
    expect(syncDateOrderError({}, { pickupDate: "2026-12-10", deliveryDate: "2026-12-10" })).toEqual({});
  });

  it("leaves any other problem with the delivery date for the next send", () => {
    const errors: QuoteFieldErrors = { deliveryDate: "Delivery date cannot be in the past" };
    expect(syncDateOrderError(errors, { pickupDate: "", deliveryDate: "2026-01-01" })).toBe(errors);
  });

  it("puts the order mark over another delivery error when the dates disagree", () => {
    const errors: QuoteFieldErrors = { deliveryDate: "Delivery date cannot be in the past" };
    expect(syncDateOrderError(errors, { pickupDate: "2026-12-12", deliveryDate: "2026-12-10" })).toEqual({
      deliveryDate: DELIVERY_BEFORE_PICKUP,
    });
  });

  it("returns the same object when nothing changes, so React state does not churn", () => {
    const clean: QuoteFieldErrors = { phone: "Enter a 10-digit Indian mobile number" };
    expect(syncDateOrderError(clean, { pickupDate: "2026-12-09", deliveryDate: "2026-12-10" })).toBe(clean);
    expect(syncDateOrderError(clean, { pickupDate: "", deliveryDate: "" })).toBe(clean);

    const marked: QuoteFieldErrors = { deliveryDate: DELIVERY_BEFORE_PICKUP };
    expect(syncDateOrderError(marked, { pickupDate: "2026-12-12", deliveryDate: "2026-12-10" })).toBe(marked);
  });

  it("ignores a date that is still half typed", () => {
    const clean: QuoteFieldErrors = {};
    expect(syncDateOrderError(clean, { pickupDate: "2026-12-12", deliveryDate: "2026-12" })).toBe(clean);
  });
});
