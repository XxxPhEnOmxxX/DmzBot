// The `e2e` pairing descriptor: in the QR link's `e2e` parameter, in the pair response and in the endpoint list.
// Wire spec: companion/src/e2e/README.md, "Pairing payload and descriptors".
import { b64u, fromB64u } from "./credentials.ts";
import { isPublicKey, PUBLIC_KEY_BYTES } from "./noise.ts";

export const DESCRIPTOR_VERSION = 1;
export const MAX_DESCRIPTOR_CHARS = 1024;
export type DescriptorRoutes = "any" | "local";

export interface E2EDescriptor {
  v: 1;
  /** b64u of the 65-byte transport key `T.pub` */
  k: string;
  /** "local": the computer restricted this device to Wi-Fi and Tailscale. */
  routes?: DescriptorRoutes;
}

export function encodeDescriptor(descriptor: E2EDescriptor): string {
  const json = JSON.stringify({ v: 1, k: descriptor.k, ...(descriptor.routes ? { routes: descriptor.routes } : {}) });
  return b64u(Buffer.from(json, "utf8"));
}

export function descriptorFor(transportPublicKey: Uint8Array, routes?: DescriptorRoutes): E2EDescriptor {
  const base = { v: 1 as const, k: b64u(transportPublicKey) };
  return routes === "local" ? { ...base, routes: "local" } : base;
}

/** `update` means a newer version: the phone says "Update the MausBot app" and never falls back to plain pairing.
 * `reject` refuses the whole invite. */
export type DescriptorParse =
  | { outcome: "ok"; descriptor: E2EDescriptor; transportKey: Buffer }
  | { outcome: "update" }
  | { outcome: "reject"; reason: string };

/** Accepts either the b64u text (the QR parameter) or the already-decoded object (a JSON response field). */
export function parseDescriptor(input: unknown): DescriptorParse {
  const reject = (reason: string): DescriptorParse => ({ outcome: "reject", reason });
  let value: unknown = input;
  if (typeof input === "string") {
    if (input.length > MAX_DESCRIPTOR_CHARS) return reject("too_long");
    const bytes = fromB64u(input);
    if (!bytes) return reject("base64");
    try {
      value = JSON.parse(bytes.toString("utf8"));
    } catch {
      return reject("json");
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return reject("json");
  const fields = value as Record<string, unknown>;
  if (!Number.isSafeInteger(fields.v) || (fields.v as number) < 1) return reject("version");
  if ((fields.v as number) > DESCRIPTOR_VERSION) return { outcome: "update" };
  const transportKey = typeof fields.k === "string" ? fromB64u(fields.k) : null;
  if (!transportKey || transportKey.length !== PUBLIC_KEY_BYTES || !isPublicKey(transportKey)) return reject("key");
  // `h` and `r` named a relay, which this build neither offers nor dials.
  if (fields.h !== undefined || fields.r !== undefined) return reject("relay");
  if (fields.routes !== undefined && fields.routes !== "any" && fields.routes !== "local") return reject("routes");
  const routes = fields.routes === undefined ? {} : { routes: fields.routes as DescriptorRoutes };
  return { outcome: "ok", descriptor: { v: 1, k: fields.k as string, ...routes }, transportKey };
}
