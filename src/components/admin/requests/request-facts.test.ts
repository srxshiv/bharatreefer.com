import { describe, expect, it } from "vitest";
import {
  countTrucks,
  describeShownDay,
  emailRecipients,
  listedLoadSize,
  placedPercent,
  shownCompany,
  truckButtonLabel,
  truckProgress,
  trucksSummary,
} from "./request-facts";

/** A calendar day as the database stores it: midnight UTC. */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const weighed = { dedicated: false, quantityKg: 10_000 };
const dedicated = { dedicated: true, quantityKg: null };

describe("describeShownDay", () => {
  it("shows the delivery date when there is one", () => {
    expect(describeShownDay({ pickupDate: day("2026-12-07"), deliveryDate: day("2026-12-09") })).toBe("delivery 9 Dec");
    expect(describeShownDay({ pickupDate: null, deliveryDate: day("2026-12-09") })).toBe("delivery 9 Dec");
  });

  it("falls back to the pickup date when only that is known", () => {
    expect(describeShownDay({ pickupDate: day("2026-12-07"), deliveryDate: null })).toBe("pickup 7 Dec");
  });

  it("is null for a request with no dates", () => {
    expect(describeShownDay({ pickupDate: null, deliveryDate: null })).toBeNull();
  });
});

describe("shownCompany", () => {
  it("prefers the registered client's company to the one typed on the form", () => {
    expect(shownCompany({ companyName: "acme", client: { companyName: "Acme Foods Pvt Ltd" } })).toBe("Acme Foods Pvt Ltd");
    expect(shownCompany({ companyName: null, client: { companyName: "Acme Foods Pvt Ltd" } })).toBe("Acme Foods Pvt Ltd");
  });

  it("uses the request's own company when it has no client", () => {
    expect(shownCompany({ companyName: "Walk-in Traders", client: null })).toBe("Walk-in Traders");
    expect(shownCompany({ companyName: null, client: null })).toBeNull();
  });
});

describe("listedLoadSize", () => {
  it("is the weight of a weighed request", () => {
    expect(listedLoadSize({ quantityKg: 12_500, loadDescription: null, dedicated: false })).toBe("12,500 kg");
  });

  it("is what was written about a dedicated load", () => {
    expect(listedLoadSize({ quantityKg: null, loadDescription: "32 ft container, 14 pallets", dedicated: true })).toBe(
      "32 ft container, 14 pallets",
    );
  });

  it("leaves a dedicated booking nobody described to its badge", () => {
    expect(listedLoadSize({ quantityKg: null, loadDescription: null, dedicated: true })).toBeNull();
    expect(listedLoadSize({ quantityKg: null, loadDescription: "   ", dedicated: true })).toBeNull();
  });
});

describe("countTrucks", () => {
  it("counts in words", () => {
    expect(countTrucks(1)).toBe("1 truck");
    expect(countTrucks(3)).toBe("3 trucks");
  });
});

describe("truckProgress", () => {
  it("says a weighed request needs a truck until its whole weight is placed", () => {
    expect(truckProgress(weighed, 0, 0)).toEqual({ placed: false, label: "Needs a truck" });
    expect(truckProgress(weighed, 4_000, 1)).toEqual({ placed: false, label: "6,000 kg needs a truck" });
    expect(truckProgress(weighed, 10_000, 2)).toEqual({ placed: true, label: "On trucks" });
  });

  it("goes by trucks, not kilograms, for a dedicated booking", () => {
    expect(truckProgress(dedicated, 0, 0)).toEqual({ placed: false, label: "Needs a truck" });
    // Its "placed kilograms" are truck payloads: they say nothing about the load.
    expect(truckProgress(dedicated, 9_000, 1)).toEqual({ placed: true, label: "1 truck allotted" });
    expect(truckProgress(dedicated, 31_000, 2)).toEqual({ placed: true, label: "2 trucks allotted" });
  });

  it("goes by whether there is a truck when a weighed request has lost its weight", () => {
    const noWeight = { dedicated: false, quantityKg: null };
    expect(truckProgress(noWeight, 0, 0)).toEqual({ placed: false, label: "Needs a truck" });
    expect(truckProgress(noWeight, 4_000, 1)).toEqual({ placed: true, label: "On trucks" });
  });
});

describe("trucksSummary", () => {
  it("gives the weight placed for a weighed request", () => {
    expect(trucksSummary(weighed, 4_000, 1)).toBe("4,000 kg of 10,000 kg placed");
  });

  it("counts trucks for a dedicated booking", () => {
    expect(trucksSummary(dedicated, 0, 0)).toBe("No truck yet");
    expect(trucksSummary(dedicated, 9_000, 1)).toBe("1 truck allotted");
    expect(trucksSummary(dedicated, 31_000, 2)).toBe("2 trucks allotted");
  });
});

describe("placedPercent", () => {
  it("is the share of the weight on trucks, kept between 0 and 100", () => {
    expect(placedPercent(10_000, 2_500)).toBe(25);
    expect(placedPercent(10_000, 12_000)).toBe(100);
    expect(placedPercent(10_000, 0)).toBe(0);
  });

  it("is 0 rather than a division by nothing when there is no weight", () => {
    expect(placedPercent(null, 9_000)).toBe(0);
    expect(placedPercent(0, 9_000)).toBe(0);
  });
});

describe("truckButtonLabel", () => {
  const none = { placedKg: 0, askedKg: 0, truckCount: 0 };

  it("lets an admin choose a truck and staff ask for one", () => {
    expect(truckButtonLabel(weighed, { ...none, isAdmin: true })).toBe("Choose truck");
    expect(truckButtonLabel(weighed, { ...none, isAdmin: false })).toBe("Request truck");
  });

  it("only shows the fleet once a weighed request is fully placed", () => {
    expect(truckButtonLabel(weighed, { isAdmin: true, placedKg: 10_000, askedKg: 0, truckCount: 2 })).toBe("View in fleet");
    expect(truckButtonLabel(weighed, { isAdmin: true, placedKg: 4_000, askedKg: 0, truckCount: 1 })).toBe("Choose truck");
  });

  it("counts what staff have already asked for", () => {
    expect(truckButtonLabel(weighed, { isAdmin: false, placedKg: 4_000, askedKg: 6_000, truckCount: 1 })).toBe("View in fleet");
    // An admin can still place the rest themselves.
    expect(truckButtonLabel(weighed, { isAdmin: true, placedKg: 4_000, askedKg: 6_000, truckCount: 1 })).toBe("Choose truck");
  });

  it("always offers a dedicated booking another truck", () => {
    expect(truckButtonLabel(dedicated, { ...none, isAdmin: true })).toBe("Choose truck");
    expect(truckButtonLabel(dedicated, { ...none, isAdmin: false })).toBe("Request truck");
    expect(truckButtonLabel(dedicated, { isAdmin: true, placedKg: 9_000, askedKg: 0, truckCount: 1 })).toBe("Add another truck");
    expect(truckButtonLabel(dedicated, { isAdmin: false, placedKg: 9_000, askedKg: 9_000, truckCount: 1 })).toBe(
      "Request another truck",
    );
  });
});

describe("emailRecipients", () => {
  it("is just the request's address when it has no client", () => {
    expect(emailRecipients("someone@example.com", [])).toEqual(["someone@example.com"]);
    expect(emailRecipients(null, [])).toEqual([]);
  });

  it("lists every client address first, then the request's own if it is another one", () => {
    expect(emailRecipients("driver@acme.in", ["rahul@acme.in", "accounts@acme.in"])).toEqual([
      "rahul@acme.in",
      "accounts@acme.in",
      "driver@acme.in",
    ]);
  });

  it("does not repeat an address, however it is written", () => {
    expect(emailRecipients(" Rahul@Acme.in ", ["rahul@acme.in", "accounts@acme.in"])).toEqual([
      "rahul@acme.in",
      "accounts@acme.in",
    ]);
  });
});
