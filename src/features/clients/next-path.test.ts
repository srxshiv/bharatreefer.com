import { describe, expect, it } from "vitest";
import { clientDestination, clientDestinationFromReferer } from "./next-path";

describe("clientDestination", () => {
  it("goes to the portal's home when no page was asked for", () => {
    expect(clientDestination(null)).toBe("/client");
    expect(clientDestination(undefined)).toBe("/client");
    expect(clientDestination("")).toBe("/client");
  });

  it("goes back to the portal page the client was sent away from", () => {
    expect(clientDestination("/client/requests")).toBe("/client/requests");
    expect(clientDestination("/client/requests/cmabc123")).toBe("/client/requests/cmabc123");
    expect(clientDestination("/client/requests?status=booked&page=2")).toBe("/client/requests?status=booked&page=2");
  });

  it("never leaves the portal", () => {
    expect(clientDestination("/")).toBe("/client");
    expect(clientDestination("/desk")).toBe("/client");
    expect(clientDestination("/desk/quotes/abc")).toBe("/client");
    expect(clientDestination("/clients")).toBe("/client");
    expect(clientDestination("/clientele/anything")).toBe("/client");
    expect(clientDestination("client/requests")).toBe("/client");
  });

  it("never goes to another site", () => {
    expect(clientDestination("https://evil.example/client/requests")).toBe("/client");
    expect(clientDestination("//evil.example/client/requests")).toBe("/client");
    expect(clientDestination("/\\evil.example/client/")).toBe("/client");
    expect(clientDestination("/client/\\evil.example")).toBe("/client");
    expect(clientDestination("javascript:alert(1)//client/")).toBe("/client");
    expect(clientDestination("/client/\nrequests")).toBe("/client");
  });

  it("is not fooled by a path that climbs back out of the portal", () => {
    expect(clientDestination("/client/../desk")).toBe("/client");
    expect(clientDestination("/client/requests/../../desk/team")).toBe("/client");
    expect(clientDestination("/client/%2e%2e/desk")).toBe("/client");
  });

  it("does not bounce a signed-in client back to a signed-out page", () => {
    expect(clientDestination("/client/login")).toBe("/client");
    expect(clientDestination("/client/login?next=/client/requests")).toBe("/client");
    expect(clientDestination("/client/register")).toBe("/client");
    expect(clientDestination("/client/forgot-password")).toBe("/client");
    expect(clientDestination("/client/set-password?token=abc")).toBe("/client");
  });
});

describe("clientDestinationFromReferer", () => {
  it("reads the page from the sign-in page's own address", () => {
    expect(clientDestinationFromReferer("https://bharatreefer.com/client/login?next=%2Fclient%2Frequests%2Fabc")).toBe(
      "/client/requests/abc",
    );
    expect(
      clientDestinationFromReferer("https://bharatreefer.com/client/login?next=%2Fclient%2Frequests%3Fpage%3D2"),
    ).toBe("/client/requests?page=2");
  });

  it("falls back to the portal's home", () => {
    expect(clientDestinationFromReferer(null)).toBe("/client");
    expect(clientDestinationFromReferer("")).toBe("/client");
    expect(clientDestinationFromReferer("not a url")).toBe("/client");
    expect(clientDestinationFromReferer("https://bharatreefer.com/client/login")).toBe("/client");
    expect(clientDestinationFromReferer("https://bharatreefer.com/client/login?next=%2Fdesk")).toBe("/client");
    expect(clientDestinationFromReferer("https://bharatreefer.com/client/login?next=https%3A%2F%2Fevil.example")).toBe(
      "/client",
    );
  });
});
