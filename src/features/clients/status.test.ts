import { describe, expect, it } from "vitest";
import { CLIENT_STATUS_LABELS, clientStatus } from "./status";

describe("clientStatus", () => {
  it("is invited until someone sets a password", () => {
    expect(clientStatus({ disabledAt: null, hasPassword: false })).toBe("INVITED");
  });

  it("is active once it has a password", () => {
    expect(clientStatus({ disabledAt: null, hasPassword: true })).toBe("ACTIVE");
  });

  it("is switched off whether or not it has a password", () => {
    const at = new Date("2026-12-07T06:30:00.000Z");
    expect(clientStatus({ disabledAt: at, hasPassword: true })).toBe("DISABLED");
    expect(clientStatus({ disabledAt: at, hasPassword: false })).toBe("DISABLED");
  });

  it("is worded the way the Clients page shows it", () => {
    expect(CLIENT_STATUS_LABELS).toEqual({
      ACTIVE: "Active",
      INVITED: "Invited, not yet signed in",
      DISABLED: "Switched off",
    });
  });
});
