import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_BANDS } from "@/config/materials";
import { DEFAULT_BUSINESS } from "@/config/site";
import type { QuoteConfirmation } from "@/features/quotes/state";
import { Confirmation } from "./confirmation";

// What the customer sees once a request is sent: the two dates are optional, so each has a row
// only when it was given.

const confirmation: QuoteConfirmation = {
  reference: "BR-7K3Q9F",
  originCity: "Ludhiana",
  originState: "Punjab",
  destinationCity: "Mumbai",
  destinationState: "Maharashtra",
  material: "FROZEN",
  quantityKg: 12_500,
  loadType: "FULL_LOAD",
  trucks: [{ capacityKg: 16_000, count: 1 }],
  pickupDate: null,
  deliveryDate: null,
  contactName: "Sunil Kumar",
  phone: "+919820012345",
};

const render = (overrides: Partial<QuoteConfirmation> = {}) =>
  renderToStaticMarkup(
    createElement(Confirmation, {
      confirmation: { ...confirmation, ...overrides },
      business: DEFAULT_BUSINESS,
      bands: DEFAULT_BANDS,
      onReset: () => {},
    }),
  );

describe("Confirmation", () => {
  it("shows the reference, the route and the weight", () => {
    const html = render();
    expect(html).toContain("BR-7K3Q9F");
    expect(html).toContain("Ludhiana, Punjab");
    expect(html).toContain("Mumbai, Maharashtra");
    expect(html).toContain("12,500 kg");
  });

  it("leaves out the dates nobody gave", () => {
    const html = render();
    expect(html).not.toContain(">Pickup<");
    expect(html).not.toContain(">Delivery<");
  });

  it("shows each date that was given", () => {
    const both = render({ pickupDate: "2026-12-07", deliveryDate: "2026-12-09" });
    expect(both).toContain(">Pickup<");
    expect(both).toContain("7 Dec 2026");
    expect(both).toContain(">Delivery<");
    expect(both).toContain("9 Dec 2026");

    const deliveryOnly = render({ deliveryDate: "2026-12-09" });
    expect(deliveryOnly).not.toContain(">Pickup<");
    expect(deliveryOnly).toContain(">Delivery<");
  });
});
