import { renderEmail, type RenderedEmail } from "@/lib/email-layout";

// The emails about a client's portal account. One address may be read by someone other than
// the contact person on the account, so neither greets anyone by name.

/**
 * Sends a client address the link that sets the account's first password. `selfRegistered`
 * words it for a business that signed up on the website, rather than one the team added.
 */
export function clientInviteEmail(parts: {
  brand: string;
  companyName: string;
  email: string;
  url: string;
  /** "7 days" */
  validFor: string;
  selfRegistered: boolean;
  /** Where to ask for another link once this one has run out. */
  newLinkUrl: string;
}): RenderedEmail {
  const opening = parts.selfRegistered
    ? `Thank you for registering ${parts.companyName} with ${parts.brand}. One step is left: choose a password.`
    : `${parts.brand} has opened a client portal for ${parts.companyName}. Choose a password to start using it.`;
  return renderEmail({
    brand: parts.brand,
    subject: `Set up your ${parts.brand} client portal`,
    heading: "Set up your client portal",
    intro: `${opening} In the portal you can see every quote and shipment, follow your trucks live and send new requests. The button below works once, for the next ${parts.validFor}.`,
    rows: [
      { label: "Company", value: parts.companyName },
      { label: "Sign in with", value: parts.email },
    ],
    action: { label: "Choose your password", url: parts.url },
    // Every address on the account gets its own link, and the first one used sets the password
    // for all of them, so the others need to know why theirs stopped working.
    footer: `Your company's account has one password, shared by all its email addresses. If a colleague has already chosen it, sign in with that password and your own address. If the button has stopped working, ask for a new link at ${parts.newLinkUrl}. Not expecting this email? Ignore it and nothing happens.`,
  });
}

/** Sends a client address the link that lets them choose a new password. */
export function clientPasswordResetEmail(parts: {
  brand: string;
  companyName: string;
  email: string;
  url: string;
  /** "30 minutes" */
  validFor: string;
}): RenderedEmail {
  return renderEmail({
    brand: parts.brand,
    subject: `Reset your ${parts.brand} client portal password`,
    heading: "Choose a new password",
    intro: `Someone asked to reset the password for ${parts.companyName}'s ${parts.brand} client portal. The button below works once, for the next ${parts.validFor}. Saving a new password signs the account out on every device.`,
    rows: [
      { label: "Company", value: parts.companyName },
      { label: "Sign in with", value: parts.email },
    ],
    action: { label: "Choose a new password", url: parts.url },
    footer: "Did not ask for this? Ignore this email. Your password stays as it is.",
  });
}
