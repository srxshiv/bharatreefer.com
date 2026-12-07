import { describe, expect, it } from "vitest";
import { inWords, summariseDeliveries } from "./link-summary";

describe("inWords", () => {
  it("joins a list the way it is said", () => {
    expect(inWords([])).toBe("");
    expect(inWords(["a@x.in"])).toBe("a@x.in");
    expect(inWords(["a@x.in", "b@x.in"])).toBe("a@x.in and b@x.in");
    expect(inWords(["a@x.in", "b@x.in", "c@x.in"])).toBe("a@x.in, b@x.in and c@x.in");
  });
});

describe("summariseDeliveries", () => {
  it("says who was invited and for how long the link works", () => {
    expect(
      summariseDeliveries([
        { status: "sent", email: "a@x.in", purpose: "INVITE" },
        { status: "sent", email: "b@x.in", purpose: "INVITE" },
      ]),
    ).toEqual({
      delivered: true,
      text: "A link to set the portal password was emailed to a@x.in and b@x.in. It works for 7 days.",
    });
  });

  it("words a reset as a new password, good for 30 minutes", () => {
    expect(summariseDeliveries([{ status: "sent", email: "a@x.in", purpose: "RESET" }])).toEqual({
      delivered: true,
      text: "A link to choose a new portal password was emailed to a@x.in. It works for 30 minutes.",
    });
  });

  it("names the addresses whose email failed, and is not delivered", () => {
    const summary = summariseDeliveries([
      { status: "sent", email: "a@x.in", purpose: "INVITE" },
      { status: "failed", email: "b@x.in", reason: "Resend responded 500" },
    ]);
    expect(summary.delivered).toBe(false);
    expect(summary.text).toContain("was emailed to a@x.in.");
    expect(summary.text).toContain("The email to b@x.in could not be sent.");
    // The mail provider's own words are for the server log, not the panel.
    expect(summary.text).not.toContain("Resend");
  });

  it("says when email is not set up", () => {
    expect(summariseDeliveries([{ status: "skipped", email: "a@x.in", purpose: "INVITE" }])).toEqual({
      delivered: false,
      text: "Email is not set up on this server, so nothing was sent to a@x.in.",
    });
  });

  it("says when the client is switched off or the address is gone", () => {
    const summary = summariseDeliveries([{ status: "unavailable", email: "a@x.in" }]);
    expect(summary.delivered).toBe(false);
    expect(summary.text).toBe("Nothing was sent to a@x.in: the client is switched off, or the address was removed.");
  });

  it("says when an address already has its links waiting", () => {
    expect(summariseDeliveries([{ status: "too-many", email: "a@x.in" }]).text).toBe(
      "a@x.in already has several links waiting. Nothing more was sent.",
    );
  });

  it("has an answer for an empty list", () => {
    expect(summariseDeliveries([])).toEqual({ delivered: false, text: "There was no address to email." });
  });
});
