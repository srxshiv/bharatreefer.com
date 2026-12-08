import type { BusinessInfo } from "@/config/site";
import { renderEmail, type EmailRow, type RenderedEmail } from "@/lib/email-layout";
import { formatDateTimeInIndia, formatIsoDate } from "@/lib/dates";
import { formatCapacity, formatKg } from "@/lib/format";
import { formatHours } from "@/lib/hours";
import { formatIndianMobile } from "@/lib/phone";
import type { LoadDay } from "./dates";
import type { TrackedLoad } from "./tracking";

/** The button a client gets when an email has no tracking link to open: their request in the portal. */
const PORTAL_LABEL = "Open in your portal";

/** How much of the customer's load a truck carries, as a sentence part. */
function onThisTruck(load: { loadKg: number; dedicated: boolean }): string {
  return load.dedicated ? "The whole truck" : formatKg(load.loadKg);
}

/** "Ramesh, +91 98123 45678", or null when the truck has no driver on record. */
function driverLine(truck: { driverName: string | null; driverPhone: string | null }): string | null {
  const parts = [truck.driverName, truck.driverPhone ? `+91 ${formatIndianMobile(truck.driverPhone)}` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** Sends a customer the tracking link for the truck carrying their load. `plate` as printed. */
export function trackingLinkEmail(load: TrackedLoad, plate: string, url: string, business: BusinessInfo): RenderedEmail {
  return renderEmail({
    brand: business.name,
    subject: `Track your load ${load.reference}: ${load.originCity} to ${load.destinationCity}`,
    heading: "Track your load",
    intro: `Hello ${load.contactName}, your load is on truck ${plate}. Follow it live with the link below.`,
    rows: [
      { label: "Reference", value: load.reference },
      { label: "From", value: load.originCity },
      { label: "To", value: load.destinationCity },
      { label: "Truck", value: plate },
      { label: "On this truck", value: onThisTruck(load) },
    ],
    action: { label: "Track your load", url },
    footer: `Questions about the delivery? Call ${formatIndianMobile(business.phone)} (${formatHours(business.hours)}) and quote your reference.`,
  });
}

/** A truck carrying (part of) the customer's load, for the notice the day before pickup. */
export type NoticeTruck = {
  /** As printed, e.g. "HR 55 AR 6518". */
  plate: string;
  capacityKg: number;
  /** How much of their load is on this truck. */
  loadKg: number;
  /** A dedicated booking has the whole truck, so no weight is quoted. */
  dedicated: boolean;
  driverName: string | null;
  /** E.164 */
  driverPhone: string | null;
  /** The truck's live location link, when it has a working one. */
  trackingUrl: string | null;
};

/** The request a truck notice is about. Dates are "YYYY-MM-DD". */
export type NoticeLoad = Omit<TrackedLoad, "loadKg" | "dedicated"> & {
  pickupDate: string | null;
  deliveryDate: string | null;
  /** The day the notice is about (see `noticeDate`). Null when the request has no dates. */
  day: LoadDay | null;
};

/**
 * Tells the customer which truck has their load, the day before pickup or delivery (or at once
 * when it is allotted later than that, or the request has no dates): the truck, the driver and,
 * if there is one, the live location. `portalUrl` is the request in the client portal, offered
 * when there is no single tracking link to open.
 */
export function truckNoticeEmail(load: NoticeLoad, trucks: NoticeTruck[], business: BusinessInfo, portalUrl?: string | null): RenderedEmail {
  const plates = trucks.map((truck) => truck.plate).join(", ");
  const several = trucks.length > 1;
  const links = trucks.filter((truck) => truck.trackingUrl);
  const these = several ? "these trucks are" : "this truck is";
  const on = load.day ? formatIsoDate(load.day.date) : null;
  const intro =
    load.day?.kind === "pickup"
      ? `${these} coming for your load on ${on}.`
      : load.day?.kind === "delivery"
        ? `${these} booked to deliver your load on ${on}.`
        : `${these} booked for your load.`;
  const action =
    links.length === 1
      ? { label: "Track your truck", url: links[0].trackingUrl! }
      : portalUrl
        ? { label: PORTAL_LABEL, url: portalUrl }
        : null;

  return renderEmail({
    brand: business.name,
    subject: `Your truck for ${load.reference}: ${plates}${load.day ? `, ${load.day.kind} ${on}` : ""}`,
    heading: several ? "Your trucks are booked" : "Your truck is booked",
    intro: `Hello ${load.contactName}, ${intro}`,
    rows: [
      { label: "Reference", value: load.reference },
      ...(load.pickupDate ? [{ label: "Pickup", value: formatIsoDate(load.pickupDate) }] : []),
      ...(load.deliveryDate ? [{ label: "Delivery", value: formatIsoDate(load.deliveryDate) }] : []),
      { label: "From", value: load.originCity },
      { label: "To", value: load.destinationCity },
      ...trucks.flatMap((truck, index): EmailRow[] => {
        const driver = driverLine(truck);
        return [
          {
            label: several ? `Truck ${index + 1}` : "Truck",
            value: `${truck.plate}, ${formatCapacity(truck.capacityKg)} truck, ${truck.dedicated ? "the whole truck" : `${formatKg(truck.loadKg)} of your load`}`,
          },
          ...(driver ? [{ label: several ? `Driver ${index + 1}` : "Driver", value: driver }] : []),
          ...(several && truck.trackingUrl ? [{ label: `Live location ${index + 1}`, value: truck.trackingUrl }] : []),
        ];
      }),
    ],
    ...(action ? { action } : {}),
    footer: `Questions on the day? Call ${formatIndianMobile(business.phone)} (${formatHours(business.hours)}) and quote your reference.`,
  });
}

/** The truck that has just left with the customer's load. */
export type TripTruck = {
  /** As printed, e.g. "HR 55 AR 6518". */
  plate: string;
  capacityKg: number;
  driverName: string | null;
  /** E.164 */
  driverPhone: string | null;
  /** The truck's live location link, when it has a working one. */
  trackingUrl: string | null;
};

/**
 * Tells the customer their load is on the road, when the trip starts: the truck, the driver and
 * their number, and the live location as the button when the truck has a working link. Without
 * one the email still goes; a client then gets their portal (`portalUrl`) as the button instead.
 */
export function tripStartedEmail(
  load: TrackedLoad & { deliveryDate: string | null },
  truck: TripTruck,
  business: BusinessInfo,
  portalUrl?: string | null,
): RenderedEmail {
  const driver = driverLine(truck);
  const action = truck.trackingUrl
    ? { label: "Track your load", url: truck.trackingUrl }
    : portalUrl
      ? { label: PORTAL_LABEL, url: portalUrl }
      : null;

  return renderEmail({
    brand: business.name,
    subject: `On the road: your load ${load.reference}, ${load.originCity} to ${load.destinationCity}`,
    heading: "Your load is on the road",
    intro:
      `Hello ${load.contactName}, truck ${truck.plate} has left with your load.` +
      (truck.trackingUrl ? " Follow it live with the link below." : ""),
    rows: [
      { label: "Reference", value: load.reference },
      { label: "From", value: load.originCity },
      { label: "To", value: load.destinationCity },
      ...(load.deliveryDate ? [{ label: "Delivery", value: formatIsoDate(load.deliveryDate) }] : []),
      { label: "Truck", value: `${truck.plate}, ${formatCapacity(truck.capacityKg)} truck` },
      { label: "On this truck", value: onThisTruck(load) },
      ...(driver ? [{ label: "Driver", value: driver }] : []),
    ],
    ...(action ? { action } : {}),
    footer: `Questions about the delivery? Call ${formatIndianMobile(business.phone)} (${formatHours(business.hours)}) and quote your reference.`,
  });
}

/**
 * Tells the customer a truck has delivered their load, when its trip ends. `complete` says the
 * whole request is now delivered; otherwise more of it is still on another truck or waiting
 * for one, and the email says so rather than sounding final.
 */
export function deliveredEmail(
  load: TrackedLoad,
  delivery: { plate: string; capacityKg: number; deliveredAt: Date; complete: boolean },
  business: BusinessInfo,
  portalUrl?: string | null,
): RenderedEmail {
  return renderEmail({
    brand: business.name,
    subject: `${delivery.complete ? "Delivered" : "Part delivered"}: your load ${load.reference}, ${load.originCity} to ${load.destinationCity}`,
    heading: delivery.complete ? "Your load has been delivered" : "Part of your load has been delivered",
    intro: delivery.complete
      ? `Hello ${load.contactName}, truck ${delivery.plate} has delivered your load. Thank you for shipping with ${business.name}.`
      : `Hello ${load.contactName}, truck ${delivery.plate} has delivered its part of your load. We will let you know as the rest arrives.`,
    rows: [
      { label: "Reference", value: load.reference },
      { label: "From", value: load.originCity },
      { label: "To", value: load.destinationCity },
      { label: "Delivered", value: formatDateTimeInIndia(delivery.deliveredAt) },
      { label: "Truck", value: `${delivery.plate}, ${formatCapacity(delivery.capacityKg)} truck` },
      { label: "On this truck", value: onThisTruck(load) },
    ],
    ...(portalUrl ? { action: { label: PORTAL_LABEL, url: portalUrl } } : {}),
    footer: `Anything not right with the delivery? Call ${formatIndianMobile(business.phone)} (${formatHours(business.hours)}) and quote your reference.`,
  });
}
