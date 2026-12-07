import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS } from "@/config/site";
import { trackingLinkEmail, tripStartedEmail, truckNoticeEmail, type NoticeLoad, type NoticeTruck } from "./emails";
import {
  isTrackingLinkFresh,
  isTruckNoticeDue,
  noticeDate,
  parseTrackingUrl,
  trackingWhatsappMessage,
  truckNoticeDueAt,
  type TrackedLoad,
} from "./tracking";

const load: TrackedLoad = {
  reference: "BR-7K3Q9F",
  contactName: "Asha Verma",
  originCity: "Azadpur",
  destinationCity: "Jaipur",
  loadKg: 2500,
  dedicated: false,
};

/** The same customer with a dedicated booking: the whole of a 9 t truck. */
const wholeTruck: TrackedLoad = { ...load, loadKg: 9000, dedicated: true };

/** A request as the truck notice needs it, with its pickup on 7 Nov unless told otherwise. */
function noticeLoad(extra: Partial<NoticeLoad> = {}): NoticeLoad {
  return {
    reference: "BR-7K3Q9F",
    contactName: "Asha Verma",
    originCity: "Azadpur",
    destinationCity: "Jaipur",
    pickupDate: "2026-11-07",
    deliveryDate: null,
    day: { kind: "pickup", date: "2026-11-07" },
    ...extra,
  };
}

function noticeTruck(extra: Partial<NoticeTruck> = {}): NoticeTruck {
  return {
    plate: "HR 55 AR 6518",
    capacityKg: 9000,
    loadKg: 2500,
    dedicated: false,
    driverName: "Ramesh",
    driverPhone: "+919812345678",
    trackingUrl: "https://track.example.in/t/AB12",
    ...extra,
  };
}

describe("parseTrackingUrl", () => {
  it("keeps web links as they are", () => {
    expect(parseTrackingUrl("  https://track.example.in/t/AB12?k=9  ")).toBe("https://track.example.in/t/AB12?k=9");
  });

  it("adds https:// to a link pasted without it", () => {
    expect(parseTrackingUrl("maps.app.goo.gl/abc123")).toBe("https://maps.app.goo.gl/abc123");
  });

  it("refuses anything that is not a web link", () => {
    expect(parseTrackingUrl("")).toBeNull();
    expect(parseTrackingUrl("call the driver")).toBeNull();
    expect(parseTrackingUrl("javascript:alert(1)")).toBeNull();
    expect(parseTrackingUrl("ftp://example.com/file")).toBeNull();
    expect(parseTrackingUrl("https://localhost/x")).toBeNull();
    expect(parseTrackingUrl(`https://example.com/${"a".repeat(2000)}`)).toBeNull();
  });
});

describe("tracking messages", () => {
  const url = "https://track.example.in/t/AB12";

  it("tells the customer which load, which truck, and where to track it", () => {
    expect(trackingWhatsappMessage(load, "HR 55 AR 6518", url, "Bharat Reefer")).toBe(
      "Hello Asha Verma, this is Bharat Reefer. Your load BR-7K3Q9F (Azadpur to Jaipur, 2,500 kg) is on truck HR 55 AR 6518. Track it live here: https://track.example.in/t/AB12",
    );
  });

  it("emails a button that opens the link", () => {
    const email = trackingLinkEmail(load, "HR 55 AR 6518", url, DEFAULT_BUSINESS);
    expect(email.subject).toBe("Track your load BR-7K3Q9F: Azadpur to Jaipur");
    expect(email.html).toContain(`href="${url}"`);
    expect(email.text).toContain(`Track your load: ${url}`);
    expect(email.text).toContain("Truck: HR 55 AR 6518");
    expect(email.text).toContain("On this truck: 2,500 kg");
  });

  it("say the whole truck, not a weight, for a dedicated booking", () => {
    expect(trackingWhatsappMessage(wholeTruck, "HR 55 AR 6518", url, "Bharat Reefer")).toContain("(Azadpur to Jaipur, whole truck) is on truck HR 55 AR 6518");
    const email = trackingLinkEmail(wholeTruck, "HR 55 AR 6518", url, DEFAULT_BUSINESS);
    expect(email.text).toContain("On this truck: The whole truck");
    expect(email.text).not.toContain("9,000 kg");
  });
});

describe("the on-the-road email", () => {
  const truck = { plate: "HR 55 AR 6518", capacityKg: 9000, driverName: "Ramesh", driverPhone: "+919812345678", trackingUrl: "https://track.example.in/t/AB12" };

  it("names the truck and the driver, with the live location as its button", () => {
    const email = tripStartedEmail({ ...load, deliveryDate: "2026-11-09" }, truck, DEFAULT_BUSINESS, "https://example.in/client/requests/q1");
    expect(email.subject).toBe("On the road: your load BR-7K3Q9F, Azadpur to Jaipur");
    expect(email.text).toContain("truck HR 55 AR 6518 has left with your load. Follow it live with the link below.");
    expect(email.text).toContain("Truck: HR 55 AR 6518, 9 t truck");
    expect(email.text).toContain("On this truck: 2,500 kg");
    expect(email.text).toContain("Driver: Ramesh, +91 98123 45678");
    expect(email.text).toContain("Delivery: 9 Nov 2026");
    // The tracking link wins over the portal as the one button.
    expect(email.text).toContain("Track your load: https://track.example.in/t/AB12");
    expect(email.text).not.toContain("Open in your portal");
  });

  it("still goes without a tracking link, with the portal as the button for a client", () => {
    const noLink = { ...truck, trackingUrl: null, driverName: null, driverPhone: null };
    const email = tripStartedEmail({ ...wholeTruck, deliveryDate: null }, noLink, DEFAULT_BUSINESS, "https://example.in/client/requests/q1");
    expect(email.text).toContain("truck HR 55 AR 6518 has left with your load.");
    expect(email.text).not.toContain("Follow it live");
    expect(email.text).toContain("On this truck: The whole truck");
    expect(email.text).not.toContain("Driver:");
    expect(email.text).not.toContain("Delivery:");
    expect(email.text).toContain("Open in your portal: https://example.in/client/requests/q1");

    const plain = tripStartedEmail({ ...load, deliveryDate: null }, noLink, DEFAULT_BUSINESS);
    expect(plain.html).not.toContain("<a href=");
  });
});

describe("truck notices", () => {
  it("are due at 8 am India time the day before pickup", () => {
    expect(truckNoticeDueAt("2026-11-07").toISOString()).toBe("2026-11-06T02:30:00.000Z");
    // Across a month end.
    expect(truckNoticeDueAt("2026-12-01").toISOString()).toBe("2026-11-30T02:30:00.000Z");
  });

  it("tell the customer the truck, the driver and the live location", () => {
    const email = truckNoticeEmail(noticeLoad(), [noticeTruck()], DEFAULT_BUSINESS);
    expect(email.subject).toBe("Your truck for BR-7K3Q9F: HR 55 AR 6518, pickup 7 Nov 2026");
    expect(email.text).toContain("this truck is coming for your load on 7 Nov 2026.");
    expect(email.text).toContain("Pickup: 7 Nov 2026");
    expect(email.text).not.toContain("Delivery:");
    expect(email.text).toContain("Truck: HR 55 AR 6518, 9 t truck, 2,500 kg of your load");
    expect(email.text).toContain("Driver: Ramesh, +91 98123 45678");
    expect(email.text).toContain("Track your truck: https://track.example.in/t/AB12");
  });

  it("lists every truck when the load is split", () => {
    const truck = noticeTruck({ loadKg: 4000, driverName: null, driverPhone: null, trackingUrl: null });
    const email = truckNoticeEmail(
      noticeLoad({ contactName: "Asha", originCity: "A", destinationCity: "B" }),
      [truck, { ...truck, plate: "HR 55 AR 6348" }],
      DEFAULT_BUSINESS,
    );
    expect(email.text).toContain("Your trucks are booked");
    expect(email.text).toContain("Truck 1: HR 55 AR 6518");
    expect(email.text).toContain("Truck 2: HR 55 AR 6348");
    expect(email.text).not.toContain("Track your truck");
  });

  it("speak of the delivery when that is the day they are about", () => {
    const email = truckNoticeEmail(
      noticeLoad({ pickupDate: "2026-11-05", deliveryDate: "2026-11-07", day: { kind: "delivery", date: "2026-11-07" } }),
      [noticeTruck()],
      DEFAULT_BUSINESS,
    );
    expect(email.subject).toBe("Your truck for BR-7K3Q9F: HR 55 AR 6518, delivery 7 Nov 2026");
    expect(email.text).toContain("this truck is booked to deliver your load on 7 Nov 2026.");
    // Both dates are still listed.
    expect(email.text).toContain("Pickup: 5 Nov 2026");
    expect(email.text).toContain("Delivery: 7 Nov 2026");
  });

  it("name no day for a request without dates, and the whole truck for a dedicated booking", () => {
    const email = truckNoticeEmail(
      noticeLoad({ pickupDate: null, deliveryDate: null, day: null }),
      [noticeTruck({ loadKg: 9000, dedicated: true, trackingUrl: null })],
      DEFAULT_BUSINESS,
    );
    expect(email.subject).toBe("Your truck for BR-7K3Q9F: HR 55 AR 6518");
    expect(email.text).toContain("Hello Asha Verma, this truck is booked for your load.");
    expect(email.text).not.toContain("Pickup:");
    expect(email.text).not.toContain("Delivery:");
    expect(email.text).toContain("Truck: HR 55 AR 6518, 9 t truck, the whole truck");
    expect(email.text).not.toContain("9,000 kg");
  });

  it("offer a client their portal when there is no single tracking link to open", () => {
    const portal = "https://example.in/client/requests/q1";
    const without = truckNoticeEmail(noticeLoad(), [noticeTruck({ trackingUrl: null })], DEFAULT_BUSINESS, portal);
    expect(without.text).toContain(`Open in your portal: ${portal}`);
    const withLink = truckNoticeEmail(noticeLoad(), [noticeTruck()], DEFAULT_BUSINESS, portal);
    expect(withLink.text).toContain("Track your truck: https://track.example.in/t/AB12");
    expect(withLink.text).not.toContain("Open in your portal");
  });
});

describe("noticeDate", () => {
  const today = "2026-12-07";
  const none = { pickupDate: null, deliveryDate: null };

  it("is the pickup when that is the only date", () => {
    expect(noticeDate({ ...none, pickupDate: "2026-12-09" }, today)).toEqual({ kind: "pickup", date: "2026-12-09" });
  });

  it("is the delivery when that is the only date", () => {
    expect(noticeDate({ ...none, deliveryDate: "2026-12-09" }, today)).toEqual({ kind: "delivery", date: "2026-12-09" });
  });

  it("is the earlier of the two when both are still to come, pickup first on the same day", () => {
    expect(noticeDate({ pickupDate: "2026-12-09", deliveryDate: "2026-12-11" }, today)).toEqual({ kind: "pickup", date: "2026-12-09" });
    expect(noticeDate({ pickupDate: "2026-12-09", deliveryDate: "2026-12-09" }, today)).toEqual({ kind: "pickup", date: "2026-12-09" });
  });

  it("is today when the delivery is today", () => {
    expect(noticeDate({ ...none, deliveryDate: today }, today)).toEqual({ kind: "delivery", date: today });
  });

  it("skips a pickup that has passed for a delivery today", () => {
    expect(noticeDate({ pickupDate: "2026-12-05", deliveryDate: today }, today)).toEqual({ kind: "delivery", date: today });
  });

  it("is nothing when both dates have passed, or there are none", () => {
    expect(noticeDate({ pickupDate: "2026-12-01", deliveryDate: "2026-12-06" }, today)).toBeNull();
    expect(noticeDate(none, today)).toBeNull();
  });
});

describe("isTruckNoticeDue", () => {
  const today = "2026-12-07";
  // 10 am in India on 7 Dec: after that morning's 8 am.
  const morning = new Date("2026-12-07T04:30:00Z");
  // 7 am in India on 7 Dec: before it.
  const early = new Date("2026-12-07T01:30:00Z");
  const none = { pickupDate: null, deliveryDate: null };

  it("is due at once for a request with no dates", () => {
    expect(isTruckNoticeDue(none, today, early)).toBe(true);
  });

  it("is due at once when the delivery is today, so a truck allotted today is announced straight away", () => {
    expect(isTruckNoticeDue({ ...none, deliveryDate: today }, today, early)).toBe(true);
    expect(isTruckNoticeDue({ pickupDate: "2026-12-05", deliveryDate: today }, today, early)).toBe(true);
  });

  it("is due from 8 am India time the day before", () => {
    expect(isTruckNoticeDue({ ...none, pickupDate: "2026-12-08" }, today, early)).toBe(false);
    expect(isTruckNoticeDue({ ...none, pickupDate: "2026-12-08" }, today, morning)).toBe(true);
    expect(isTruckNoticeDue({ ...none, deliveryDate: "2026-12-08" }, today, morning)).toBe(true);
  });

  it("waits for its morning when the day is further off", () => {
    expect(isTruckNoticeDue({ pickupDate: "2026-12-09", deliveryDate: "2026-12-11" }, today, morning)).toBe(false);
    // The pickup has passed, so the delivery is the day it is about.
    expect(isTruckNoticeDue({ pickupDate: "2026-12-05", deliveryDate: "2026-12-11" }, today, morning)).toBe(false);
  });

  it("is never due once every date has passed", () => {
    expect(isTruckNoticeDue({ pickupDate: "2026-12-01", deliveryDate: "2026-12-06" }, today, morning)).toBe(false);
    expect(isTruckNoticeDue({ ...none, pickupDate: "2026-12-06" }, today, morning)).toBe(false);
  });
});

describe("isTrackingLinkFresh", () => {
  const now = Date.parse("2026-11-20T10:00:00Z");
  it("trusts a link for two weeks", () => {
    expect(isTrackingLinkFresh("2026-11-07T10:00:01Z", now)).toBe(true);
    expect(isTrackingLinkFresh("2026-11-06T10:00:00Z", now)).toBe(false);
    expect(isTrackingLinkFresh(null, now)).toBe(false);
  });
});
