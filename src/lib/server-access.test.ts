import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ manages: false }));
vi.mock("./use-permission", () => ({ serverGrants: () => fixture.manages }));

const { canPairDevices, pairingBlockedReason } = await import("./server-access");

const session = { kind: "session" as const, id: "s", label: "Her iPad", expiresAt: 1 };

beforeEach(() => { fixture.manages = false; });

describe("who may manage sign-in and pairing on a server", () => {
  it("is offered to a signed-in person who manages the server, never to anyone else", () => {
    fixture.manages = true;
    expect(canPairDevices(session)).toBe(true);
    fixture.manages = false;
    expect(canPairDevices(session)).toBe(false);
    fixture.manages = true;
    expect(canPairDevices({ kind: "unauthenticated", error: "pair" })).toBe(false);
    expect(canPairDevices(null)).toBe(false);
  });

  it("names a connection without server.manage instead of showing nothing", () => {
    expect(pairingBlockedReason(session)).toBe("chat-only");
    fixture.manages = true;
    expect(pairingBlockedReason(session)).toBeNull();
    expect(pairingBlockedReason({ kind: "unauthenticated", error: "pair" })).toBeNull();
  });
});
