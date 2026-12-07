// Kept free of server-only imports so the desk's client components can show the state too.

/**
 * Where a client's portal account stands. ACTIVE: has a password and can sign in. INVITED:
 * created, but nobody has set a password from the emailed link yet. DISABLED: switched off by
 * the team; it cannot sign in, though its requests and their emails carry on.
 */
export const CLIENT_STATUSES = ["ACTIVE", "INVITED", "DISABLED"] as const;

export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  ACTIVE: "Active",
  INVITED: "Invited, not yet signed in",
  DISABLED: "Switched off",
};

/** Short forms for filter tabs, where the full label does not fit. */
export const CLIENT_STATUS_SHORT_LABELS: Record<ClientStatus, string> = {
  ACTIVE: "Active",
  INVITED: "Invited",
  DISABLED: "Switched off",
};

/** Switched off wins: such an account cannot sign in whether or not it has a password. */
export function clientStatus(client: { disabledAt: Date | null; hasPassword: boolean }): ClientStatus {
  if (client.disabledAt) return "DISABLED";
  return client.hasPassword ? "ACTIVE" : "INVITED";
}

/** How the client came to be: a team member added it, or it registered on the website. */
export const CLIENT_SOURCES = ["DESK", "SELF"] as const;

export type ClientSourceId = (typeof CLIENT_SOURCES)[number];
