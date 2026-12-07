// Plain data shared by the server and the browser. No server-only imports.

/** A client as the "which client is this for" picker lists it. */
export type ClientOption = {
  id: string;
  companyName: string;
  contactName: string;
  /** E.164 */
  phone: string;
  /** The primary address first. */
  emails: string[];
};

/** The signed-in client, trimmed to what the portal needs. */
export type PortalClient = {
  id: string;
  companyName: string;
  contactName: string;
  /** E.164 */
  phone: string;
  /** The address this browser signed in with. */
  email: string;
  /** Every address on the account, the primary first. */
  emails: string[];
};
