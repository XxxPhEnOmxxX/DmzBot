// The check some systems make before they take an address. Security: what is sent back came from outside, so it is short,
// plain and only sent once the caller proved the secret, the signature or the token.
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type { VerifyAnswer, VerifyEntry } from "./contract.ts";
import { valueAt } from "./lookup.ts";
import { valuePath } from "./schema.ts";

const param = z.string().regex(/^[\w.-]{1,80}$/);
const echo = (value: unknown): VerifyAnswer => (typeof value === "string" && /^[A-Za-z0-9._~-]{1,256}$/.test(value) ? { echo: value } : { refused: true });
const digest = (text: string) => createHash("sha256").update(text).digest();

export const verify: readonly VerifyEntry[] = [
  {
    name: "none", since: "0.2.0", options: () => ({}), form: [], approval: {},
    guide: { line: "The system does not check the address.", detail: "The default: the address only takes events." },
    examples: { valid: {}, invalid: { param: "challenge" } },
    answer: () => null,
  },
  {
    name: "query-echo", since: "0.2.0", options: () => ({ param, tokenParam: param.optional() }),
    form: [{ name: "param", control: "text" }, { name: "tokenParam", control: "text", optional: true }], approval: { param: "free", tokenParam: "free" },
    guide: { line: "Answers a GET with the value of a query parameter.", detail: "Sends back the value of `param`. With `tokenParam`, that parameter must hold the channel's verification token, which is kept outside the flow." },
    examples: { valid: { param: "challenge", tokenParam: "verify_token" }, invalid: { tokenParam: "verify_token" } },
    answer({ method, query, proven, token }, options) {
      if (method !== "GET" || !query.has(options.param as string)) return null;
      const given = options.tokenParam ? query.get(options.tokenParam as string) : null;
      const held = Boolean(token) && given !== null && timingSafeEqual(digest(given), digest(token!));
      return proven || held ? echo(query.get(options.param as string)) : { refused: true };
    },
  },
  {
    name: "body-echo", since: "0.2.0", options: () => ({ field: valuePath, when: z.strictObject({ field: valuePath, equals: z.string().min(1).max(200) }) }),
    form: [{ name: "field", control: "path" }, { name: "when.field", control: "path" }, { name: "when.equals", control: "text" }],
    approval: { field: "free", "when.field": "free", "when.equals": "free" },
    guide: { line: "Answers a POST with the value of a body field.", detail: "When the body's `when.field` is `when.equals`, the request is a check and not an event, and the value at `field` is sent back." },
    examples: { valid: { field: "challenge", when: { field: "type", equals: "url_verification" } }, invalid: { field: "challenge" } },
    answer({ method, body, proven }, options) {
      const when = options.when as { field: string; equals: string };
      if (method !== "POST" || valueAt(body, when.field) !== when.equals) return null;
      return proven ? echo(valueAt(body, options.field as string)) : { refused: true };
    },
  },
];
