import { z } from "zod";

import type { ChannelEntry } from "./contract.ts";
import { args, headerName, slotName } from "./schema.ts";

const name = z.string().regex(/^[\w.:-]{1,200}$/);
const method = z.enum(["GET", "POST"]);

/** What a poll may call. poll-run.ts runs them. */
export const pollCalls: readonly ChannelEntry[] = [
  {
    name: "mcp", since: "0.2.0", options: () => ({ server: name, tool: name, args: args.optional() }),
    form: [{ name: "server", control: "text" }, { name: "tool", control: "text" }, { name: "args", control: "json", optional: true }],
    approval: { server: "connect", tool: "connect", args: "connect" },
    guide: { line: "A tool of one of the bot's MCP servers.", detail: "Names the `server` and its `tool`. \"@cursor\" in `args` is the last value read." },
    examples: { valid: { server: "orders", tool: "list_orders", args: { since: "@cursor" } }, invalid: { server: "orders" } },
  },
  {
    name: "app", since: "0.2.0", options: () => ({ app: name, tool: name, args: args.optional() }),
    form: [{ name: "app", control: "text" }, { name: "tool", control: "text" }, { name: "args", control: "json", optional: true }],
    approval: { app: "connect", tool: "connect", args: "connect" },
    guide: { line: "A tool of a connected app.", detail: "Names the `app` and its `tool`. \"@cursor\" in `args` is the last value read." },
    examples: { valid: { app: "orders", tool: "ORDERS_LIST" }, invalid: { tool: "ORDERS_LIST" } },
  },
  {
    name: "http", since: "0.2.0", options: () => ({ url: z.url({ protocol: /^https?$/ }).max(2_000), method: method.optional(), args: args.optional(), secret: slotName.optional(), secretHeader: headerName.optional() }),
    form: [{ name: "url", control: "text" }, { name: "method", control: "choice", choices: method.options, optional: true }, { name: "args", control: "json", optional: true }, { name: "secret", control: "text", optional: true }, { name: "secretHeader", control: "text", optional: true }],
    approval: { url: "connect", method: "connect", args: "connect", secret: "connect", secretHeader: "connect" },
    guide: { line: "An address that answers JSON.", detail: "GET unless `method` says POST. `secret` is the name of a secret kept in the channel, sent in `secretHeader` (authorization when left out), over https only; its value is never written in the flow. Only public addresses are reached." },
    examples: { valid: { url: "https://api.example.com/orders", secret: "orders-key", secretHeader: "authorization" }, invalid: { url: "file:///etc/hosts" } },
  },
  {
    name: "script", since: "0.2.0", options: () => ({ code: z.string().min(1).max(32_000), args: args.optional() }),
    form: [{ name: "code", control: "long-text" }, { name: "args", control: "json", optional: true }],
    approval: { code: "connect", args: "connect" },
    guide: { line: "A script that returns the list of items.", detail: "Runs as a routine's script does, with the same limits, and returns items instead of sending a message." },
    examples: { valid: { code: "return [];" }, invalid: { code: "" } },
  },
];
