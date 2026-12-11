import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createCompanionE2E } from "./companion-e2e.mjs";
import {
  E2E_TRANSPORT_KEY_FIELD,
  companionE2EMessage,
  createE2EIdentity,
  readE2EIdentity,
  withE2EIdentity,
} from "./e2e-identity.mjs";

describe("the connection key", () => {
  it("is a P-256 key whose public half is rebuilt from the private one before it is trusted", () => {
    const identity = createE2EIdentity();
    const curve = createECDH("prime256v1");
    curve.setPrivateKey(Buffer.from(identity.privateKey, "base64url"));
    expect(Buffer.from(identity.publicKey, "base64url")).toEqual(curve.getPublicKey(undefined, "uncompressed"));
    const document = withE2EIdentity({ other: 1 }, identity);
    expect(readE2EIdentity(document)).toEqual(identity);
    expect(document.other).toBe(1);
    const other = createE2EIdentity();
    expect(readE2EIdentity({ [E2E_TRANSPORT_KEY_FIELD]: { ...identity, publicKey: other.publicKey } })).toBeNull();
    expect(readE2EIdentity({ [E2E_TRANSPORT_KEY_FIELD]: { ...identity, version: 2 } })).toBeNull();
    expect(readE2EIdentity({ [E2E_TRANSPORT_KEY_FIELD]: { ...identity, privateKey: `${identity.privateKey}=` } })).toBeNull();
  });

  it("goes to the sidecar as the key alone", () => {
    const identity = createE2EIdentity();
    expect(companionE2EMessage(identity)).toEqual({ type: "openmausbot:companion-e2e", transportKey: identity.privateKey });
    expect(companionE2EMessage(null)).toEqual({ type: "openmausbot:companion-e2e", transportKey: null });
  });
});

describe("the desktop's end-to-end connection", () => {
  const harness = (state) => {
    const kept = { document: {}, posted: [] };
    kept.e2e = createCompanionE2E({
      readCredentials: () => kept.document,
      updateCredentials: async (derive) => {
        kept.document = derive(kept.document);
      },
      companionState: async () => state,
      post: (message) => kept.posted.push(message),
      setTimer: () => 1,
      clearTimer: () => {},
    });
    return kept;
  };

  it("makes the key once the phone link runs, with no account, and tells the sidecar", async () => {
    const kept = harness({ enabled: true, devices: [], pairing: null });
    expect(kept.e2e.enabled).toBe(false);
    expect(kept.e2e.message()).toBeNull();
    await kept.e2e.start();
    const identity = readE2EIdentity(kept.document);
    expect(identity?.publicKey).toBe(kept.e2e.publicKey);
    expect(kept.posted).toEqual([{ type: "openmausbot:companion-e2e", transportKey: identity.privateKey }]);
    kept.e2e.spawned();
    expect(kept.posted.at(-1)).toEqual(kept.posted[0]);
    await kept.e2e.reconcile();
    expect(readE2EIdentity(kept.document)).toEqual(identity);
    kept.e2e.stop();
  });

  it("makes no key while the phone link is off or unreadable", async () => {
    for (const state of [null, { enabled: false }, { enabled: true, error: "x" }]) {
      const kept = harness(state);
      await kept.e2e.start();
      kept.e2e.spawned();
      expect(kept.e2e.enabled).toBe(false);
      expect(kept.posted).toEqual([]);
      kept.e2e.stop();
    }
  });
});
