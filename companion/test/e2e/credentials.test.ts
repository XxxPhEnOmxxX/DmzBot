import { describe, expect, it } from "vitest";

import {
  b64u,
  credentialHash,
  credentialHashFromHex,
  fromB64u,
  sameBytes,
} from "../../src/e2e/credentials.ts";
import { descriptorFor, encodeDescriptor, parseDescriptor } from "../../src/e2e/descriptor.ts";
import { generateKeyPair } from "../../src/e2e/noise.ts";

describe("base64url", () => {
  it("decodes only the canonical unpadded spelling", () => {
    const bytes = Buffer.from([0xfb, 0xff, 0x01]);
    expect(fromB64u(b64u(bytes))).toEqual(bytes);
    expect(fromB64u("-_8B")).toEqual(bytes);
    expect(fromB64u("-_8")).toEqual(bytes.subarray(0, 2));
    for (const bad of ["+/8B", "-_8B=", "-_9", "A", "-_ 8B", "AB==", "AR"]) expect(fromB64u(bad), bad).toBeNull();
  });
});

describe("the stored token hash", () => {
  it("is the hex the desktop already keeps, and nothing else parses", () => {
    const hash = credentialHash("dmz_example");
    expect(credentialHashFromHex(hash.toString("hex"))).toEqual(hash);
    expect(credentialHashFromHex(hash.toString("hex").toUpperCase())).toBeNull();
    expect(credentialHashFromHex("abc")).toBeNull();
  });

  it("compares full length", () => {
    expect(sameBytes(Buffer.from("abc"), Buffer.from("abc"))).toBe(true);
    expect(sameBytes(Buffer.from("abc"), Buffer.from("abcd"))).toBe(false);
  });
});

describe("descriptors", () => {
  it("round-trip with the transport key alone", () => {
    const T = generateKeyPair();
    const descriptor = descriptorFor(T.publicKey);
    expect(descriptor).toEqual({ v: 1, k: b64u(T.publicKey) });
    const parsed = parseDescriptor(encodeDescriptor(descriptor));
    expect(parsed.outcome === "ok" && parsed.descriptor).toEqual(descriptor);
  });

  it("refuse one that names a relay", () => {
    const k = b64u(generateKeyPair().publicKey);
    const h = b64u(Buffer.alloc(16, 1));
    const r = ["relay1.example.net"];
    for (const value of [{ v: 1, k, h, r }, { v: 1, k, r }, { v: 1, k, h }]) {
      expect(parseDescriptor(value), JSON.stringify(value)).toEqual({ outcome: "reject", reason: "relay" });
    }
  });

  it("parse a response field given as an object too", () => {
    const T = generateKeyPair();
    expect(parseDescriptor({ v: 1, k: b64u(T.publicKey) }).outcome).toBe("ok");
    expect(parseDescriptor({ v: 3 }).outcome).toBe("update");
    expect(parseDescriptor(null).outcome).toBe("reject");
  });
});
