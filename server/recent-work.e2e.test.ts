import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { scanFiles } from "./testing/file-scan.ts";

const dailyLogs = (root: string): Array<{ path: string; text: string }> => scanFiles(root, (path, bytes) => ({ path, text: bytes.toString("utf8") }),
  { skipDirs: ["node_modules"], include: (path) => /[\\/]memory[\\/]log[\\/]\d{4}-\d{2}-\d{2}\.md$/.test(path) });

// A private chat's work reaches a room only where one person reads both: on a server the room turn gets none of it
// (ADR 0011, section 2: a private conversation is read by its person alone; the room's, by whoever is in it). The old local
// case asserted the opposite, both ways (the 1:1 in the room's prompt, the room in the 1:1's); the logging of the private
// turn, which it also proved, is asserted here too.
it("on a server, keeps a private chat's work out of a room turn", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
  const env = fixture.auth!.env;
  const post = async (path: string, body: unknown) => {
    const response = await fixtureFetch(fixture.info.url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, fixture.auth!);
    const result = await response.json() as { group: { id: string; threadId: string } };
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result;
  };
  const given = () => {
    try { return readFileSync(fixture.fixtureDumpPath, "utf8"); } catch { return ""; }
  };
  try {
    // SAFETY: control-dmz returns the created bot record under `bot`
    const { bot: lead } = await runControlDmz(["new-bot", "--name", "Lead"], { env }) as { bot: { id: string } };
    await runControlDmz(["send", "--bot", lead.id, "--text", "Please reconcile the PRIVATE_SEPTEMBER_INVOICES."], { env });
    await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
    await expect.poll(() => dailyLogs(fixture.info.dataDir).some((log) => /from (chat|thread) /.test(log.text)), { timeout: 10_000 }).toBe(true);

    const { group } = await post("/api/groups", { name: "Standup", memberIds: [lead.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } } });
    await post(`/api/groups/${group.id}/messages`, { text: "Lead, what did you do today?" });
    await expect.poll(() => given().includes("Reply to the conversation above as"), { timeout: 30_000 }).toBe(true);
    await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
    expect(given()).not.toContain("Your recent work");
    expect(given()).not.toContain("PRIVATE_SEPTEMBER_INVOICES");
    expect((await (await fixtureFetch(`${fixture.info.url}/api/threads/${group.threadId}/export?format=json`, {}, fixture.auth!)).json() as { messages?: Array<{ tool?: { name?: string } }> })
      .messages?.some((message) => /recent-work brief/.test(message.tool?.name ?? ""))).toBe(false);

    await runControlDmz(["send", "--bot", lead.id, "--text", "And now?"], { env });
    await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
    // Nor does the room's work reach the person's private chat: audiences never cross (server/audience.ts mayRead, ADR 0011
    // section 2), where the local server carried both ways ("Your recent work ... room \"Standup\"").
    expect(given()).not.toContain("Your recent work");
    expect(given()).not.toContain('room "Standup"');
  } finally {
    await fixture.close();
  }
}, 180_000);
