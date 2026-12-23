// How a channel knows its system is the one calling. Security invariant: every comparison is constant-time, an empty
// secret proves nothing, and a signature covers the bytes that came, never a body parsed and written again.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type { AuthEntry, Options } from "./contract.ts";
import { headerName } from "./schema.ts";

const same = (left: string, right: string): boolean => {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(left), digest(right));
};

const prefix = z.string().min(1).max(40).regex(/^[\x20-\x7e]+$/);
const encoding = z.enum(["hex", "base64"]);

function signatureHolds(given: string | undefined, secret: string, parts: readonly (string | Uint8Array)[], options: Options): boolean {
  const lead = (options.prefix as string | undefined) ?? "";
  if (!secret || !given?.startsWith(lead)) return false;
  const base64 = options.encoding === "base64";
  const mac = createHmac("sha256", secret);
  for (const part of parts) mac.update(part);
  const sent = given.slice(lead.length);
  return same(base64 ? sent : sent.toLowerCase(), mac.digest(base64 ? "base64" : "hex"));
}

export const DEFAULT_SECRET_HEADER = "x-dmzbot-secret";
const DEFAULT_TOLERANCE_SECONDS = 300;

export const auth: readonly AuthEntry[] = [
  {
    name: "header-secret", since: "0.2.0",
    options: () => ({ header: headerName.optional(), prefix: prefix.optional() }),
    form: [{ name: "header", control: "text", optional: true }, { name: "prefix", control: "text", optional: true }], approval: { header: "free", prefix: "free" },
    guide: { line: "A secret in a header.", detail: `The system sends the channel's secret in \`header\` (${DEFAULT_SECRET_HEADER} when left out), after \`prefix\` when there is one, such as "Bearer ".` },
    examples: { valid: { header: "authorization", prefix: "Bearer " }, invalid: { header: "two words" } },
    proves({ header }, secret, options) {
      const lead = (options.prefix as string | undefined) ?? "", given = header((options.header as string | undefined) ?? DEFAULT_SECRET_HEADER);
      return Boolean(secret) && given !== undefined && given.startsWith(lead) && same(given.slice(lead.length), secret);
    },
  },
  {
    name: "path-secret", since: "0.2.0", options: () => ({}), form: [], approval: {},
    guide: { line: "The secret in the address.", detail: "For a system that cannot send a header. The address itself is the secret, so it shows wherever that system logs it." },
    examples: { valid: {}, invalid: { header: "authorization" } },
    proves: ({ pathSecret }, secret) => Boolean(secret) && pathSecret !== undefined && same(pathSecret, secret),
  },
  {
    name: "hmac-sha256", since: "0.2.0",
    options: () => ({ header: headerName, prefix: prefix.optional(), encoding: encoding.optional() }),
    form: [{ name: "header", control: "text" }, { name: "prefix", control: "text", optional: true }, { name: "encoding", control: "choice", choices: encoding.options, optional: true }],
    approval: { header: "free", prefix: "free", encoding: "free" },
    guide: { line: "An HMAC-SHA256 signature of the body.", detail: "The system signs the body with the channel's secret and sends the signature in `header`, after `prefix` when there is one, in hex (the default) or base64." },
    examples: { valid: { header: "x-hub-signature-256", prefix: "sha256=" }, invalid: { header: "x-signature", encoding: "base32" } },
    proves: ({ header, body }, secret, options) => signatureHolds(header(options.header as string), secret, [body], options),
  },
  {
    name: "hmac-timestamp", since: "0.2.0",
    options: () => ({
      header: headerName, prefix: prefix.optional(), encoding: encoding.optional(), timestampHeader: headerName,
      separator: z.enum(["dot", "colon"]).optional(), version: z.enum(["v0", "v1"]).optional(), toleranceSeconds: z.number().int().min(30).max(900).optional(),
    }),
    form: [
      { name: "header", control: "text" }, { name: "prefix", control: "text", optional: true }, { name: "encoding", control: "choice", choices: encoding.options, optional: true },
      { name: "timestampHeader", control: "text" }, { name: "separator", control: "choice", choices: ["dot", "colon"], optional: true },
      { name: "version", control: "choice", choices: ["v0", "v1"], optional: true }, { name: "toleranceSeconds", control: "number", optional: true },
    ],
    approval: {
      header: "free", prefix: "free", encoding: "free", timestampHeader: "free", separator: "free", version: "free",
      toleranceSeconds: (before = DEFAULT_TOLERANCE_SECONDS, after = DEFAULT_TOLERANCE_SECONDS) => ((after as number) > (before as number) ? [{ case: "loosen" }] : []),
    },
    guide: { line: "An HMAC-SHA256 signature of the time and the body.", detail: `Signs the time in \`timestampHeader\` (seconds since 1970), \`separator\` (dot when left out) and the body, with \`version\` and the separator first when there is one. A request over \`toleranceSeconds\` away from now (${DEFAULT_TOLERANCE_SECONDS} when left out) is refused.` },
    examples: { valid: { header: "x-signature", prefix: "v0=", timestampHeader: "x-request-timestamp", separator: "colon", version: "v0" }, invalid: { header: "x-signature", timestampHeader: "x-time", toleranceSeconds: 3_600 } },
    proves({ header, body, now }, secret, options) {
      const at = header(options.timestampHeader as string), separator = options.separator === "colon" ? ":" : ".";
      if (!at || !/^\d{1,12}$/.test(at)) return false;
      if (Math.abs(now / 1_000 - Number(at)) > ((options.toleranceSeconds as number | undefined) ?? DEFAULT_TOLERANCE_SECONDS)) return false;
      const lead = options.version ? `${options.version as string}${separator}` : "";
      return signatureHolds(header(options.header as string), secret, [`${lead}${at}${separator}`, body], options);
    },
  },
];
