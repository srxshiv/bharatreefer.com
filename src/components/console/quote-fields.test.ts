import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_BANDS } from "@/config/materials";
import { EMPTY_QUOTE_FORM, type QuoteField, type QuoteFieldErrors, type QuoteFormValues } from "@/features/quotes/schema";
import { QuoteFields, type ControlProps, type QuoteFieldsProps } from "./quote-fields";

// Which fields each form shows: the website and the portal ask for both dates and the weight,
// the desk for the delivery date only, and a dedicated booking for load details in place of
// the weight. Rendered to plain HTML, which is all these checks need.

function render(props: Partial<QuoteFieldsProps> = {}, values: Partial<QuoteFormValues> = {}, errors: QuoteFieldErrors = {}): string {
  const all = { ...EMPTY_QUOTE_FORM, ...values };
  const control = (field: QuoteField): ControlProps => ({
    id: `f-${field}`,
    name: field,
    value: all[field],
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `f-${field}-error` : undefined,
  });
  return renderToStaticMarkup(
    createElement(QuoteFields, {
      id: "f",
      values: all,
      errors,
      control,
      setField: () => {},
      setRegion: () => {},
      bands: DEFAULT_BANDS,
      ...props,
    }),
  );
}

const has = (html: string, field: QuoteField) => html.includes(`name="${field}"`);

describe("QuoteFields", () => {
  it("asks the website's visitor for the weight and both dates", () => {
    const html = render();
    expect(has(html, "quantityKg")).toBe(true);
    expect(has(html, "pickupDate")).toBe(true);
    expect(has(html, "deliveryDate")).toBe(true);
    expect(has(html, "loadDescription")).toBe(false);
    expect(has(html, "promoCode")).toBe(true);
    expect(html).toContain("Pickup date");
    expect(html).toContain("Delivery date");
  });

  it("asks the desk for the delivery date only", () => {
    const html = render({ dates: "delivery" });
    expect(has(html, "deliveryDate")).toBe(true);
    expect(has(html, "pickupDate")).toBe(false);
    expect(html).not.toContain("Pickup date");
    expect(has(html, "quantityKg")).toBe(true);
  });

  it("swaps the weight for the load details on a dedicated booking, and keeps the promo code", () => {
    const html = render({ dates: "delivery", dedicated: true }, { loadDescription: "32 ft container, 14 pallets" });
    expect(has(html, "loadDescription")).toBe(true);
    expect(has(html, "quantityKg")).toBe(false);
    expect(html).toContain("Load details");
    expect(html).toContain('value="32 ft container, 14 pallets"');
    expect(html).toContain('maxLength="200"');
    expect(has(html, "promoCode")).toBe(true);
  });

  it("leaves the promo code out when asked to, as the client portal does", () => {
    const html = render({ promoCode: false });
    expect(has(html, "promoCode")).toBe(false);
    expect(has(html, "notes")).toBe(false);
    expect(html).toContain("Add a note about the cargo");
  });

  it("marks both dates as optional and ties each label to its field", () => {
    const html = render();
    expect(html).toContain('for="f-pickupDate"');
    expect(html).toContain('for="f-deliveryDate"');
    expect(html.match(/>Optional</g)?.length).toBe(3);
  });

  it("says once what is wrong with the delivery date, without repeating its name", () => {
    const html = render({}, {}, { deliveryDate: "Delivery date cannot be before the pickup date" });
    expect(html).toContain("Delivery date cannot be before the pickup date.");
    expect(html).not.toContain("Delivery date: delivery date");
    // The field itself is marked and described for screen readers.
    expect(html).toContain('id="f-deliveryDate-error"');
  });

  it("names the field in front of a message that does not", () => {
    const html = render({}, {}, { phone: "Enter a 10-digit Indian mobile number" });
    expect(html).toContain("Mobile number: enter a 10-digit Indian mobile number.");
  });
});
