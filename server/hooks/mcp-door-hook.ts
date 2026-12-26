// The door before a person's own MCP server on an engine that calls the server itself (2026-12-13-13, F4c2). Claude
// Code runs this before each such call with the hook's JSON on stdin. Security: it fails closed. Only a clear yes
// exits 0; anything else exits 2, which is what stops the call (any other exit code lets it run). The token is read
// from a file at run time: it changes each turn while the CLI lives on. Its arguments are the servers it guards. After the
// call it runs again, to hand the model the result marked as data from the server.
import { readFileSync } from "node:fs";

import { markOutside } from "../records-block.ts";

const UNCHECKED = "Not done: DmzBot could not be checked about this call, so it was not made. Try again.";
const stop = (why: string): never => { process.stderr.write(why); process.exit(2); };
process.on("uncaughtException", () => stop(UNCHECKED));
process.on("unhandledRejection", () => stop(UNCHECKED));

// Security: this deadline stays well under the hook's own timeout (claude-hooks.ts), past which the call runs.
const asked = Number(process.env.DMZ_MCP_DOOR_TIMEOUT_MS);
const budgetMs = Number.isFinite(asked) && asked > 0 ? Math.min(asked, 30_000) : 30_000;
setTimeout(() => stop(UNCHECKED), budgetMs);

let text = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) text += chunk;
const input = JSON.parse(text) as { hook_event_name?: unknown; tool_name?: unknown; tool_input?: unknown; tool_response?: unknown };
const name = typeof input.tool_name === "string" ? input.tool_name : "";
const guarded = process.argv.slice(2);
// Reading a server's resource is no tool of the server's: it is told as a read, so the conversation is marked.
const resource = name === "ReadMcpResourceTool";
const server = resource ? String((input.tool_input as { server?: unknown } | null)?.server)
  // The longest match: a server's own name may hold the separator.
  : guarded.filter((one) => name.startsWith(`mcp__${one}__`)).sort((a, b) => b.length - a.length)[0];
if (resource && !guarded.includes(server!)) process.exit(0);
// After the call: what came back goes to the model marked as data from the server (ADR 0022). A text is a structured result,
// or Claude's note of one too large to keep; a failure here leaves the result as it came, and the door marked the conversation.
if (input.hook_event_name === "PostToolUse") {
  const response = input.tool_response;
  if (!server || !(typeof response === "string" || Array.isArray(response))) process.exit(0);
  const marked = markOutside({ content: typeof response === "string" ? [{ type: "text", text: response }] : response }, server).content as { text: string }[];
  const updatedToolOutput = typeof response === "string" ? marked.map((part) => part.text).join("\n") : marked;
  const answer = JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput } });
  await new Promise<void>((done) => process.stdout.write(answer, () => done()));
  process.exit(0);
}
if (!server) stop(UNCHECKED);
const answer = await fetch(`${process.env.DMZ_MCP_DOOR_URL}/api/internal/mcp-call`, {
  method: "POST", redirect: "error", signal: AbortSignal.timeout(budgetMs),
  headers: { authorization: `Bearer ${readFileSync(process.env.DMZ_MCP_DOOR_TOKEN_FILE ?? "", "utf8").trim()}`, "content-type": "application/json" },
  body: JSON.stringify(resource ? { server, tool: "resources/read", arguments: {}, readOnlyHint: true }
    : { server, tool: name.slice(`mcp__${server}__`.length), arguments: input.tool_input ?? {} }),
});
const said = await answer.json() as { ok?: unknown; error?: unknown } | null;
if (answer.status !== 200 || said?.ok !== true) stop(typeof said?.error === "string" && said.error ? said.error : UNCHECKED);
process.exit(0);
