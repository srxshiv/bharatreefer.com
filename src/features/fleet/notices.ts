import "server-only";
import { siteUrl } from "@/config/site";
import { clientRequestPath } from "@/features/clients/cookie";
import { quoteRecipients } from "@/features/clients/recipients";
import { getSiteContent } from "@/features/content/data";
import { dateInIndia, toIsoDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { deliveredEmail, tripStartedEmail, truckNoticeEmail, type NoticeTruck } from "./emails";
import { formatPlate } from "./plate";
import { isTrackingLinkFresh, isTruckNoticeDue, noticeDate } from "./tracking";

/**
 * The request in the client portal, for the button on an email that has no tracking link. Only
 * for a request that belongs to a client who can still sign in.
 */
function portalUrlFor(quote: { id: string; client: { disabledAt: Date | null } | null }): string | null {
  return quote.client && !quote.client.disabledAt ? `${siteUrl}${clientRequestPath(quote.id)}` : null;
}

/**
 * Emails each customer which truck has their load, once it is due (`isTruckNoticeDue`: from
 * 8 am India time the day before the pickup or delivery, or straight away for a request with no
 * dates): one email per request, listing its trucks, to everyone the request's emails go to.
 * Runs daily from /api/cron/truck-notices, and straight after a truck is allotted, a load moved
 * or a date changed (`quoteId`), so a late allotment is announced at once.
 * Never throws; returns how many went and how many could not be sent.
 */
export async function sendDueTruckNotices(scope: { quoteId?: string } = {}): Promise<{ sent: number; failed: number }> {
  try {
    const now = new Date();
    // A pickup or delivery today or tomorrow, in India: later ones are not due yet, and a
    // request whose dates have all passed has left. One with no dates at all is due at once.
    const todayIso = dateInIndia();
    const soon = { gte: new Date(`${todayIso}T00:00:00Z`), lte: new Date(`${dateInIndia(1)}T00:00:00Z`) };
    const candidates = await db().truckAssignment.findMany({
      where: {
        deliveredAt: null,
        noticeSentAt: null,
        ...(scope.quoteId ? { quoteRequestId: scope.quoteId } : {}),
        quoteRequest: {
          status: "QUOTED",
          OR: [{ pickupDate: soon }, { deliveryDate: soon }, { pickupDate: null, deliveryDate: null }],
        },
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        loadKg: true,
        vehicle: {
          select: { plateNumber: true, capacityKg: true, driverName: true, driverPhone: true, trackingUrl: true, trackingUrlSetAt: true },
        },
        quoteRequest: {
          select: {
            id: true,
            reference: true,
            contactName: true,
            email: true,
            clientId: true,
            client: { select: { disabledAt: true } },
            dedicated: true,
            originCity: true,
            destinationCity: true,
            pickupDate: true,
            deliveryDate: true,
          },
        },
      },
    });

    const due = new Map<string, typeof candidates>();
    for (const assignment of candidates) {
      const { id, pickupDate, deliveryDate } = assignment.quoteRequest;
      const dates = { pickupDate: pickupDate ? toIsoDate(pickupDate) : null, deliveryDate: deliveryDate ? toIsoDate(deliveryDate) : null };
      if (!isTruckNoticeDue(dates, todayIso, now)) continue;
      due.set(id, [...(due.get(id) ?? []), assignment]);
    }
    if (due.size === 0) return { sent: 0, failed: 0 };

    const { business } = await getSiteContent();
    const replyTo = business.alertEmail ?? business.email;
    let sent = 0;
    let failed = 0;

    for (const [quoteId, assignments] of due) {
      const quote = assignments[0].quoteRequest;
      // Nobody to write to: left unclaimed, so it goes once the request or its client has an address.
      const to = await quoteRecipients(quote);
      if (to.length === 0) continue;

      // Claimed before sending, so two runs at the same time cannot both send it.
      const claimed: typeof assignments = [];
      for (const assignment of assignments) {
        const { count } = await db().truckAssignment.updateMany({
          where: { id: assignment.id, noticeSentAt: null },
          data: { noticeSentAt: now },
        });
        if (count === 1) claimed.push(assignment);
      }
      if (claimed.length === 0) continue;

      const trucks: NoticeTruck[] = claimed.map(({ loadKg, vehicle }) => ({
        plate: formatPlate(vehicle.plateNumber),
        capacityKg: vehicle.capacityKg,
        loadKg,
        dedicated: quote.dedicated,
        driverName: vehicle.driverName,
        driverPhone: vehicle.driverPhone,
        trackingUrl: vehicle.trackingUrl && isTrackingLinkFresh(vehicle.trackingUrlSetAt, now.getTime()) ? vehicle.trackingUrl : null,
      }));
      const dates = {
        pickupDate: quote.pickupDate ? toIsoDate(quote.pickupDate) : null,
        deliveryDate: quote.deliveryDate ? toIsoDate(quote.deliveryDate) : null,
      };
      const outcome = await sendEmail({
        to,
        replyTo,
        ...truckNoticeEmail(
          {
            reference: quote.reference,
            contactName: quote.contactName,
            originCity: quote.originCity,
            destinationCity: quote.destinationCity,
            ...dates,
            day: noticeDate(dates, todayIso),
          },
          trucks,
          business,
          portalUrlFor(quote),
        ),
      });

      if (outcome.status === "sent") {
        sent += 1;
        await db().quoteActivity.create({
          data: {
            quoteRequestId: quoteId,
            type: "NOTIFICATION",
            body: `Truck details (${trucks.map((truck) => truck.plate).join(", ")}) emailed to ${to.join(", ")}`,
          },
        });
      } else {
        // Not sent (email not set up, or it failed): released, so the next run tries again.
        await db().truckAssignment.updateMany({ where: { id: { in: claimed.map((assignment) => assignment.id) } }, data: { noticeSentAt: null } });
        if (outcome.status === "failed") {
          failed += 1;
          console.error(`[email] Truck notice for ${quote.reference} to ${to.join(", ")} failed: ${outcome.reason}`);
        }
      }
    }
    return { sent, failed };
  } catch (error) {
    console.error("[email] Could not send the truck notices", error);
    return { sent: 0, failed: 0 };
  }
}

/**
 * Tells every customer with a load on a truck that it is on the road, when its trip starts: the
 * truck, the driver and, when the truck has a working one, the live location link. One email
 * per request, to everyone the request's emails go to, each noted on the request's timeline.
 * `startedAt` is the trip it is called for (what `startTrip` returned): if that trip has ended
 * by the time this runs, or another has begun, nothing is sent. Nothing can be loaded onto a
 * truck on a trip, so whatever is on board now was on board when it left.
 * Runs after the panel has answered. Never throws; returns how many went and how many failed.
 */
export async function notifyTripStarted(vehicleId: string, startedAt: Date): Promise<{ sent: number; failed: number }> {
  try {
    const now = new Date();
    const [vehicle, onBoard, { business }] = await Promise.all([
      db().vehicle.findUnique({
        where: { id: vehicleId },
        select: {
          plateNumber: true,
          capacityKg: true,
          driverName: true,
          driverPhone: true,
          status: true,
          tripStartedAt: true,
          trackingUrl: true,
          trackingUrlSetAt: true,
        },
      }),
      db().truckAssignment.findMany({
        where: { vehicleId, deliveredAt: null, quoteRequest: { status: "QUOTED" } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          loadKg: true,
          quoteRequest: {
            select: {
              id: true,
              reference: true,
              contactName: true,
              email: true,
              clientId: true,
              client: { select: { disabledAt: true } },
              dedicated: true,
              originCity: true,
              destinationCity: true,
              deliveryDate: true,
            },
          },
        },
      }),
      getSiteContent(),
    ]);
    if (!vehicle || vehicle.status !== "ON_TRIP" || vehicle.tripStartedAt?.getTime() !== startedAt.getTime()) {
      return { sent: 0, failed: 0 };
    }

    const plate = formatPlate(vehicle.plateNumber);
    const trackingUrl = vehicle.trackingUrl && isTrackingLinkFresh(vehicle.trackingUrlSetAt, now.getTime()) ? vehicle.trackingUrl : null;
    const truck = { plate, capacityKg: vehicle.capacityKg, driverName: vehicle.driverName, driverPhone: vehicle.driverPhone, trackingUrl };
    const replyTo = business.alertEmail ?? business.email;

    // One email per request: a truck carries a request once, but nothing here relies on it.
    const loads = new Map<string, { quote: (typeof onBoard)[number]["quoteRequest"]; loadKg: number; assignmentIds: string[] }>();
    for (const assignment of onBoard) {
      const load = loads.get(assignment.quoteRequest.id) ?? { quote: assignment.quoteRequest, loadKg: 0, assignmentIds: [] };
      load.loadKg += assignment.loadKg;
      load.assignmentIds.push(assignment.id);
      loads.set(assignment.quoteRequest.id, load);
    }

    const results = await Promise.all(
      [...loads.values()].map(async ({ quote, loadKg, assignmentIds }): Promise<"sent" | "failed" | "none"> => {
        const to = await quoteRecipients(quote);
        if (to.length === 0) return "none";
        const outcome = await sendEmail({
          to,
          replyTo,
          ...tripStartedEmail(
            {
              reference: quote.reference,
              contactName: quote.contactName,
              originCity: quote.originCity,
              destinationCity: quote.destinationCity,
              loadKg,
              dedicated: quote.dedicated,
              deliveryDate: quote.deliveryDate ? toIsoDate(quote.deliveryDate) : null,
            },
            truck,
            business,
            portalUrlFor(quote),
          ),
        });
        // Email is not set up: nothing went, so the timeline says nothing.
        if (outcome.status === "skipped") return "none";

        if (outcome.status === "failed") {
          console.error(`[email] On-the-road notice for ${quote.reference} to ${to.join(", ")} failed: ${outcome.reason}`);
        } else {
          // It names the truck and the driver too, so the "which truck is coming" notice
          // would only repeat it.
          await db().truckAssignment.updateMany({ where: { id: { in: assignmentIds }, noticeSentAt: null }, data: { noticeSentAt: now } });
        }
        await db().quoteActivity.create({
          data: {
            quoteRequestId: quote.id,
            type: "NOTIFICATION",
            body:
              outcome.status === "sent"
                ? `On-the-road notice for ${plate} emailed to ${to.join(", ")}${trackingUrl ? `: ${trackingUrl}` : ""}`
                : `On-the-road notice for ${plate} could not be emailed to ${to.join(", ")}`,
          },
        });
        return outcome.status;
      }),
    );
    return {
      sent: results.filter((result) => result === "sent").length,
      failed: results.filter((result) => result === "failed").length,
    };
  } catch (error) {
    console.error("[email] Could not send the on-the-road notices", error);
    return { sent: 0, failed: 0 };
  }
}

/**
 * Emails each customer whose load a truck has just delivered (`endTrip`), once per request, to
 * every address that gets its emails. The email says whether the whole request has arrived or
 * only this truck's part. Each one is noted on the request's timeline. Runs after the panel has
 * answered, and never throws.
 */
export async function notifyTripEnded(vehicleId: string, endedAt: Date): Promise<{ sent: number; failed: number }> {
  try {
    const [vehicle, delivered, { business }] = await Promise.all([
      db().vehicle.findUnique({ where: { id: vehicleId }, select: { plateNumber: true, capacityKg: true } }),
      // The loads this trip delivered: they were all stamped with the moment it ended.
      db().truckAssignment.findMany({
        where: { vehicleId, deliveredAt: endedAt },
        orderBy: { createdAt: "asc" },
        select: {
          loadKg: true,
          quoteRequest: {
            select: {
              id: true,
              reference: true,
              status: true,
              contactName: true,
              email: true,
              clientId: true,
              client: { select: { disabledAt: true } },
              dedicated: true,
              originCity: true,
              destinationCity: true,
            },
          },
        },
      }),
      getSiteContent(),
    ]);
    if (!vehicle || delivered.length === 0) return { sent: 0, failed: 0 };

    const plate = formatPlate(vehicle.plateNumber);
    const replyTo = business.alertEmail ?? business.email;
    const loads = new Map<string, { quote: (typeof delivered)[number]["quoteRequest"]; loadKg: number }>();
    for (const assignment of delivered) {
      const load = loads.get(assignment.quoteRequest.id) ?? { quote: assignment.quoteRequest, loadKg: 0 };
      load.loadKg += assignment.loadKg;
      loads.set(assignment.quoteRequest.id, load);
    }

    const results = await Promise.all(
      [...loads.values()].map(async ({ quote, loadKg }): Promise<"sent" | "failed" | "none"> => {
        // Taken back to an earlier stage, lost or set aside as spam since: not worth an email.
        if (quote.status !== "COMPLETED" && quote.status !== "QUOTED") return "none";
        const to = await quoteRecipients(quote);
        if (to.length === 0) return "none";
        const outcome = await sendEmail({
          to,
          replyTo,
          ...deliveredEmail(
            {
              reference: quote.reference,
              contactName: quote.contactName,
              originCity: quote.originCity,
              destinationCity: quote.destinationCity,
              loadKg,
              dedicated: quote.dedicated,
            },
            { plate, capacityKg: vehicle.capacityKg, deliveredAt: endedAt, complete: quote.status === "COMPLETED" },
            business,
            portalUrlFor(quote),
          ),
        });
        if (outcome.status === "skipped") return "none";
        if (outcome.status === "failed") {
          console.error(`[email] Delivery notice for ${quote.reference} to ${to.join(", ")} failed: ${outcome.reason}`);
        }
        await db().quoteActivity.create({
          data: {
            quoteRequestId: quote.id,
            type: "NOTIFICATION",
            body:
              outcome.status === "sent"
                ? `Delivery notice for ${plate} emailed to ${to.join(", ")}`
                : `Delivery notice for ${plate} could not be emailed to ${to.join(", ")}`,
          },
        });
        return outcome.status;
      }),
    );
    return {
      sent: results.filter((result) => result === "sent").length,
      failed: results.filter((result) => result === "failed").length,
    };
  } catch (error) {
    console.error("[email] Could not send the delivery notices", error);
    return { sent: 0, failed: 0 };
  }
}
