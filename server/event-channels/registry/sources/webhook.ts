import type { SourceEntry } from "../contract.ts";
import { nameOf, oneOf } from "../schema.ts";

export const webhook: SourceEntry = {
  name: "webhook", since: "0.2.0", connector: "webhook",
  options: (lists) => ({ auth: oneOf(lists, "auth"), body: nameOf(lists, "body").optional(), verify: oneOf(lists, "verify").optional() }),
  form: [{ name: "auth", control: "entry", list: "auth" }, { name: "body", control: "entry", list: "body", optional: true }, { name: "verify", control: "entry", list: "verify", optional: true }],
  guide: { line: "The system calls an address of this channel.", detail: "`auth` says how the caller proves itself, `body` what it sends (json when left out) and `verify` how it checks the address first (none when left out)." },
  examples: { valid: { auth: { kind: "path-secret" }, body: "form" }, invalid: { body: "json" } },
};
