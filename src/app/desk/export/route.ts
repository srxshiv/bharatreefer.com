import type { NextRequest } from "next/server";
import { describeCreator } from "@/components/admin/requests/creator";
import { getSiteContent } from "@/features/content/data";
import { exportQuoteRequests } from "@/features/quotes/admin";
import { parseInboxFilters } from "@/features/quotes/filters";
import { STATUS_LABELS } from "@/features/quotes/status";
import { toCsv } from "@/lib/csv";
import { dateInIndia, formatDateTimeInIndia, toIsoDate } from "@/lib/dates";
import { LOAD_TYPE_LABELS, formatTrucks } from "@/lib/format";
import { formatIndianMobile } from "@/lib/phone";
import { parseTruckPlan } from "@/lib/truck-plan";

const HEADER = [
  "Reference",
  "Received",
  "Status",
  "Customer",
  "Company",
  "Client",
  "Phone",
  "Email",
  "From city",
  "From state",
  "To city",
  "To state",
  "Temperature",
  "Weight (kg)",
  "Dedicated",
  "Load details",
  "Load type",
  "Vehicles",
  "Pickup date",
  "Delivery date",
  "Quoted (INR)",
  "Customer notes",
  "Entered by",
  "Promo code",
  "Brought by",
];

/** Downloads the quote requests matching the inbox filters as a CSV file. */
export async function GET(request: NextRequest) {
  const filters = parseInboxFilters(Object.fromEntries(request.nextUrl.searchParams));
  // `ids` exports just the rows ticked in the list.
  const ids = request.nextUrl.searchParams.get("ids")?.split(",").filter((id) => /^[a-z0-9]{10,40}$/i.test(id)).slice(0, 500);
  // Checks the session itself and redirects to sign-in when there is none.
  const quotes = await exportQuoteRequests(filters, ids?.length ? ids : undefined);
  const { bands } = await getSiteContent();

  const rows = quotes.map((quote) => [
    quote.reference,
    formatDateTimeInIndia(quote.createdAt),
    STATUS_LABELS[quote.status],
    quote.contactName,
    quote.companyName ?? "",
    // The registered client the request is filed under, which need not be the company typed on it.
    quote.client?.companyName,
    formatIndianMobile(quote.phone),
    quote.email,
    quote.originCity,
    quote.originState,
    quote.destinationCity,
    quote.destinationState,
    bands[quote.material].label,
    // Stays a number so the column can be summed; a dedicated booking has no weight and is empty.
    quote.quantityKg,
    quote.dedicated ? "Yes" : "",
    quote.loadDescription,
    LOAD_TYPE_LABELS[quote.loadType],
    formatTrucks(parseTruckPlan(quote.truckPlan)),
    quote.pickupDate ? toIsoDate(quote.pickupDate) : "",
    quote.deliveryDate ? toIsoDate(quote.deliveryDate) : "",
    quote.quotedAmount,
    quote.notes,
    describeCreator(quote.createdBy) ?? (quote.viaPortal ? "Client portal" : "Website"),
    quote.promoCode,
    quote.referrer?.name,
  ]);

  return new Response(toCsv([HEADER, ...rows]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="quote-requests-${dateInIndia()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
