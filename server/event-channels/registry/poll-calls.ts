import { z } from "zod";

import { scanScript } from "../../routine-script.ts";
import { appToolProblem, mcpToolProblem, scriptProblem } from "../read-only.ts";
import type { CallEntry } from "./contract.ts";
import { args, headerName, oneOf, publicUrl, slotName } from "./schema.ts";

const name = z.string().regex(/^[\w.:-]{1,200}$/);
const method = z.enum(["GET", "POST"]);

const SHOWN = 10;
const usesText = (uses: readonly string[]) => (uses.length ? [...uses.slice(0, SHOWN), ...(uses.length > SHOWN ? [`+${uses.length - SHOWN}`] : [])].join(", ") : "-");

/** What a poll may call. poll-run.ts runs them. */
export const pollCalls: readonly CallEntry[] = [
  {
    name: "mcp", since: "0.2.0", options: () => ({ server: name, tool: name, args: args.optional() }),
    form: [{ name: "server", control: "text" }, { name: "tool", control: "text" }, { name: "args", control: "json", optional: true }],
    approval: { server: "connect", tool: "connect", args: "connect" },
    guide: { line: "A tool of one of the bot's MCP servers.", detail: "Names the `server` and its `tool`, one whose name says it only reads. \"@cursor\" in `args` is the last value read." },
    fits: ({ tool }) => { const message = mcpToolProblem(tool as string); return message ? { option: "tool", message } : null; },
    card: ({ server, tool }) => ({ server: server as string, tool: tool as string }),
    examples: { valid: { server: "orders", tool: "list_orders", args: { since: "@cursor" } }, invalid: { server: "orders" } },
  },
  {
    name: "app", since: "0.2.0", options: () => ({ app: name, tool: name, args: args.optional() }),
    form: [{ name: "app", control: "text" }, { name: "tool", control: "text" }, { name: "args", control: "json", optional: true }],
    approval: { app: "connect", tool: "connect", args: "connect" },
    guide: { line: "A tool of a connected app.", detail: "Names the `app` and its `tool`, one that only reads. \"@cursor\" in `args` is the last value read." },
    fits: ({ app, tool }) => { const message = appToolProblem(tool as string, app as string); return message ? { option: "tool", message } : null; },
    card: ({ app, tool }) => ({ app: app as string, tool: tool as string }),
    examples: { valid: { app: "orders", tool: "ORDERS_LIST" }, invalid: { tool: "ORDERS_LIST" } },
  },
  {
    name: "http", since: "0.2.0", options: (lists) => ({ url: publicUrl, method: method.optional(), args: args.optional(), secret: slotName.optional(), secretHeader: headerName.optional(), pages: oneOf(lists, "pages").optional() }),
    form: [{ name: "url", control: "text" }, { name: "method", control: "choice", choices: method.options, optional: true }, { name: "args", control: "json", optional: true }, { name: "secret", control: "text", optional: true }, { name: "secretHeader", control: "text", optional: true }, { name: "pages", control: "entry", list: "pages", optional: true }],
    approval: { url: "connect", method: "connect", args: "connect", secret: "connect", secretHeader: "connect", pages: "connect" },
    guide: { line: "An address that answers JSON.", detail: "GET unless `method` says POST. `secret` is the name of a secret kept in the channel, sent in `secretHeader` (authorization when left out), over https only; its value is never written in the flow. A key never goes in the address or in `args`. `pages` says how the system hands over the rest of a long list, up to 10 pages; without it only the first answer is read. Only public addresses are reached." },
    card: ({ url }) => ({ address: new URL(url as string).origin }),
    mayChange: ({ method: how }) => how !== undefined && how !== "GET",
    examples: { valid: { url: "https://api.example.com/orders", secret: "orders-key", secretHeader: "authorization" }, invalid: { url: "file:///etc/hosts" } },
  },
  {
    name: "script", since: "0.2.0", atOnce: 1, options: () => ({ code: z.string().min(1).max(32_000), args: args.optional() }),
    form: [{ name: "code", control: "long-text" }, { name: "args", control: "json", optional: true }],
    approval: { code: "connect", args: "connect" },
    guide: { line: "A script that returns the list of items.", detail: "Runs as a routine's script does, with the same limits, and returns items instead of sending a message: `items` is the path to the list in what it returns, or \"@body\" when it returns the list itself. A `state` beside the list (64 KB) comes back as `state` in the next round. Its app tools may only read." },
    fits: ({ code }) => { const message = scriptProblem(code as string); return message ? { option: "code", message } : null; },
    card: ({ code }) => { const scan = scanScript(code as string); return { uses: usesText(scan.ok ? scan.uses : []) }; },
    mayChange: ({ code }) => { const scan = scanScript(code as string); return !scan.ok || scan.uses.some((use) => use !== "fetch" && !use.startsWith("app:")); },
    examples: { valid: { code: "return [];" }, invalid: { code: "" } },
  },
];
