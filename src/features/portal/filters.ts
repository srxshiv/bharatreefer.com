import { CLIENT_STATUS_LABELS, PORTAL_STATUSES, type PortalStatus } from "./status";

// What the portal's request list is narrowed by, as it travels in the address: which status
// tab, what was searched for, which page. Plain functions, shared by the page, the data layer
// and the tests.

export const PORTAL_PAGE_SIZE = 10;

/** Longest search text read from the address. */
export const MAX_SEARCH_LENGTH = 60;

export type PortalTab = "ALL" | PortalStatus;

export const PORTAL_TABS: readonly PortalTab[] = ["ALL", ...PORTAL_STATUSES];

export const TAB_LABELS: Record<PortalTab, string> = { ALL: "All", ...CLIENT_STATUS_LABELS };

/** How each tab is written in the address: `?status=booked`. "All" is the default and is left out. */
const TAB_SLUGS: Record<PortalStatus, string> = {
  NEW: "received",
  CONTACTED: "review",
  QUOTED: "booked",
  COMPLETED: "delivered",
  LOST: "closed",
};

export type PortalFilters = {
  status: PortalTab;
  /** Search text: part of a reference, or of a loading or unloading city. */
  q: string;
  /** From 1. */
  page: number;
};

export const DEFAULT_PORTAL_FILTERS: PortalFilters = { status: "ALL", q: "", page: 1 };

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** Reads the filters from the address. Anything unrecognised falls back to its default. */
export function parsePortalFilters(params: RawParams): PortalFilters {
  const slug = first(params.status).toLowerCase();
  const status = PORTAL_STATUSES.find((id) => TAB_SLUGS[id] === slug) ?? "ALL";
  const q = first(params.q).replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH_LENGTH);
  const page = Number(first(params.page));
  return { status, q, page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1 };
}

/** The filters as a query string ("?status=booked&q=mumbai&page=2"), or "" for the defaults. */
export function portalQuery(filters: PortalFilters): string {
  const params = new URLSearchParams();
  if (filters.status !== "ALL") params.set("status", TAB_SLUGS[filters.status]);
  if (filters.q) params.set("q", filters.q);
  if (filters.page > 1) params.set("page", String(filters.page));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** The tab's value in the address, for the search form's hidden field. Empty for "All". */
export function tabSlug(tab: PortalTab): string {
  return tab === "ALL" ? "" : TAB_SLUGS[tab];
}

/** Whether the list is narrowed at all, so an empty result can offer the way back. */
export function isNarrowed(filters: PortalFilters): boolean {
  return filters.status !== "ALL" || filters.q !== "" || filters.page > 1;
}

/** How many pages `total` rows make. At least one, so "page 1 of 1" holds for an empty list. */
export function pageCount(total: number, size = PORTAL_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}
