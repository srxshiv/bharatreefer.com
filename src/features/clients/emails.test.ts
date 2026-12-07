import { describe, expect, it } from "vitest";
import { clientInviteEmail, clientPasswordResetEmail } from "./emails";

const URL = "https://bharatreefer.com/client/set-password?token=abc_DEF-123";
const NEW_LINK = "https://bharatreefer.com/client/forgot-password";

describe("clientInviteEmail", () => {
  const parts = {
    brand: "Bharat Reefer",
    companyName: "Himalaya Dairy Foods",
    email: "accounts@himalayadairy.in",
    url: URL,
    validFor: "7 days",
    selfRegistered: false,
    newLinkUrl: NEW_LINK,
  };
  const email = clientInviteEmail(parts);

  it("is the invitation to set up the portal", () => {
    expect(email.subject).toBe("Set up your Bharat Reefer client portal");
    expect(email.text).toContain("Set up your client portal");
  });

  it("includes the company, the address, the link and how long it works in both versions", () => {
    for (const body of [email.html, email.text]) {
      expect(body).toContain("Himalaya Dairy Foods");
      expect(body).toContain("accounts@himalayadairy.in");
      expect(body).toContain(URL);
      expect(body).toContain("7 days");
      expect(body).toContain(NEW_LINK);
    }
  });

  it("says the team opened the account, or thanks a business that registered itself", () => {
    expect(email.text).toContain("Bharat Reefer has opened a client portal for Himalaya Dairy Foods.");
    expect(email.text).not.toContain("Thank you for registering");

    const self = clientInviteEmail({ ...parts, selfRegistered: true });
    expect(self.text).toContain("Thank you for registering Himalaya Dairy Foods with Bharat Reefer.");
    expect(self.text).not.toContain("has opened a client portal");
    expect(self.subject).toBe(email.subject);
  });

  it("explains that the account's addresses share one password", () => {
    expect(email.text).toContain("one password, shared by all its email addresses");
    expect(email.text).toContain("Not expecting this email? Ignore it and nothing happens.");
  });

  it("escapes the company name", () => {
    const hostile = clientInviteEmail({ ...parts, companyName: "<script>alert(1)</script>" });
    expect(hostile.html).not.toContain("<script");
    expect(hostile.html).toContain("&lt;script&gt;");
  });
});

describe("clientPasswordResetEmail", () => {
  const email = clientPasswordResetEmail({
    brand: "Bharat Reefer",
    companyName: "Himalaya Dairy Foods",
    email: "accounts@himalayadairy.in",
    url: URL,
    validFor: "30 minutes",
  });

  it("names the client portal in the subject line, not the desk", () => {
    expect(email.subject).toBe("Reset your Bharat Reefer client portal password");
    expect(email.subject).not.toContain("desk");
  });

  it("includes the company, the address, the link and how long it works in both versions", () => {
    for (const body of [email.html, email.text]) {
      expect(body).toContain("Himalaya Dairy Foods");
      expect(body).toContain("accounts@himalayadairy.in");
      expect(body).toContain(URL);
      expect(body).toContain("30 minutes");
    }
  });

  it("tells someone who did not ask that nothing changes", () => {
    expect(email.text).toContain("Your password stays as it is.");
  });
});
