import { beforeEach, describe, expect, it, vi } from "vitest";

const findAddress = vi.fn();
const findEmails = vi.fn();

vi.mock("@/lib/db", () => ({
  db: () => ({ clientEmail: { findUnique: findAddress, findMany: findEmails } }),
}));

const { findActiveClientIdByEmail, quoteRecipients } = await import("./recipients");

function client(overrides: Partial<{ disabledAt: Date | null; source: "DESK" | "SELF"; activatedAt: Date | null }> = {}) {
  return { client: { id: "c1", disabledAt: null, source: "DESK", activatedAt: null, ...overrides } };
}

beforeEach(() => {
  findAddress.mockReset();
  findEmails.mockReset();
});

describe("findActiveClientIdByEmail", () => {
  it("files under a client the team created, before they have set a password", async () => {
    findAddress.mockResolvedValue(client());
    expect(await findActiveClientIdByEmail(" Ops@Frostline.test ")).toBe("c1");
    expect(findAddress).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "ops@frostline.test" } }));
  });

  it("does not file under a self-registered client that has not confirmed the address", async () => {
    findAddress.mockResolvedValue(client({ source: "SELF", activatedAt: null }));
    expect(await findActiveClientIdByEmail("a@b.test")).toBeNull();
  });

  it("files under a self-registered client once they have set a password", async () => {
    findAddress.mockResolvedValue(client({ source: "SELF", activatedAt: new Date() }));
    expect(await findActiveClientIdByEmail("a@b.test")).toBe("c1");
  });

  it("never files under a switched-off client, or an unknown address", async () => {
    findAddress.mockResolvedValue(client({ disabledAt: new Date() }));
    expect(await findActiveClientIdByEmail("a@b.test")).toBeNull();
    findAddress.mockResolvedValue(null);
    expect(await findActiveClientIdByEmail("a@b.test")).toBeNull();
  });
});

describe("quoteRecipients", () => {
  it("is every client address, primary first, plus the request's own if different, once each", async () => {
    findEmails.mockResolvedValue([{ email: "anita@frostline.test" }, { email: "ops@frostline.test" }]);
    expect(await quoteRecipients({ email: "OPS@frostline.test", clientId: "c1" })).toEqual([
      "anita@frostline.test",
      "ops@frostline.test",
    ]);
    expect(await quoteRecipients({ email: "buyer@else.test", clientId: "c1" })).toEqual([
      "anita@frostline.test",
      "ops@frostline.test",
      "buyer@else.test",
    ]);
  });

  it("is the request's own address without a client, and nobody without either", async () => {
    expect(await quoteRecipients({ email: "a@b.test", clientId: null })).toEqual(["a@b.test"]);
    expect(await quoteRecipients({ email: null, clientId: null })).toEqual([]);
    expect(findEmails).not.toHaveBeenCalled();
  });
});
