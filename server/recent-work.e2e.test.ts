import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { scanFiles } from "./testing/file-scan.ts";

const dailyLogs = (root: string): Array<{ path: string; text: string }> => scanFiles(root, (path, bytes) => ({ path, text: bytes.toString("utf8") }),
  { skipDirs: ["node_modules"], include: (path) => /[\\/]memory[\\/]log[\\/]\d{4}-\d{2}-\d{2}\.md$/.test(path) });

// serverMode: false. A private chat's work reaches a room only where one person reads both: on a server the room turn
// gets none of it (ADR 0011), as the server-mode case below proves; step 3c of the removal plan leaves this one here.
it("carries a bot's recent 1:1 work into a room turn, tells the room, logs the turn, and carries the room back", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: false });
  const env = { DMZBOT_URL: fixture.info.url };
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as { [key: string]: unknown };
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result;
  };
  const dump = () => {
    try {
      // SAFETY: the fake CLI writes exactly this shape; a missing or partial file reads as no dump yet
      return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { systemPrompt?: string; prompt?: unknown };
    } catch {
      return undefined;
    }
  };
  // A warm process keeps its launch-time instructions; a part that changed since arrives in the turn's own message.
  const given = () => {
    const sent = dump();
    const content = (sent?.prompt as { message?: { content?: unknown } } | undefined)?.message?.content;
    const text = typeof content === "string" ? content
      : Array.isArray(content) ? content.map((part: { text?: unknown }) => typeof part?.text === "string" ? part.text : "").join("\n") : "";
    return `${sent?.systemPrompt ?? ""}\n${text}`;
  };
  try {
    // SAFETY: control-dmz returns the created bot record under `bot`
    const { bot: lead } = await runControlDmz(["new-bot", "--name", "Lead"], { env }) as { bot: { id: string; threadId: string } };
    // SAFETY: same shape as above
    const { bot: helper } = await runControlDmz(["new-bot", "--name", "Helper"], { env }) as { bot: { id: string } };

    await runControlDmz(["send", "--bot", lead.id, "--text", "Please reconcile the September invoices."], { env });
    await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
    const first = given();
    expect(first).not.toContain("Your recent work");

    await expect.poll(() => dailyLogs(fixture.info.dataDir).some((log) => log.path.includes(lead.id) && /from (chat|thread) /.test(log.text)), { timeout: 10_000 }).toBe(true);
    const logged = dailyLogs(fixture.info.dataDir).find((log) => log.path.includes(lead.id))!;
    expect(logged.text).toMatch(/^- \d{2}:\d{2} · from (chat|thread) .+ · .+/m);

    // SAFETY: the groups route returns the created room under `group`
    const { group } = await api("POST", "/api/groups", {
      name: "Standup", memberIds: [lead.id, helper.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } },
    }) as { group: { id: string; threadId: string } };
    await api("POST", `/api/groups/${group.id}/messages`, { text: "Lead, what did you do today?" });
    await expect.poll(() => {
      const text = dump()?.systemPrompt ?? "";
      return text.includes("Reply to the conversation above as") || JSON.stringify(dump()?.prompt ?? "").includes("Reply to the conversation above as");
    }, { timeout: 30_000 }).toBe(true);
    await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
    const room = given();
    expect(room).toContain("Your recent work");
    expect(room).toMatch(/- today \d{2}:\d{2} · 1:1 with User · (?:"[^"]*" · )?you said: "/);
    const exported = await api("GET", `/api/threads/${group.threadId}/export?format=json`) as { messages?: Array<{ kind?: string; tool?: { name?: string } }> };
    const chips = (exported.messages ?? []).filter((message) => message.kind === "activity" && /recent-work brief/.test(message.tool?.name ?? ""));
    expect(chips).toHaveLength(1);
    expect(chips[0]!.tool!.name).toBe("Lead's recent-work brief covers 1 private chat with you");

    await runControlDmz(["send", "--bot", lead.id, "--text", "And now?"], { env });
    await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
    const second = given();
    expect(second).toContain("Your recent work");
    expect(second).toContain('room "Standup" · you said: "');
    expect(dailyLogs(fixture.info.dataDir).find((log) => log.path.includes(lead.id))!.text).toContain('from room "Standup"');
    const journal = await api("GET", `/api/bots/${lead.id}/memory/journal`) as { entries: Array<{ path: string; actor: string; via: string; threadId?: string }> };
    const logRows = journal.entries.filter((entry) => entry.path.startsWith("memory/log/"));
    expect(logRows.map((row) => `${row.actor}/${row.via}`)).toEqual(["bot/turn", "bot/turn", "bot/turn"]);
    // SAFETY: /api/bots lists every bot with its main thread
    const leadThread = ((await api("GET", "/api/bots")) as { bots: Array<{ id: string; threadId: string }> }).bots.find((bot) => bot.id === lead.id)!.threadId;
    expect(logRows.map((row) => row.threadId).sort()).toEqual([leadThread, leadThread, group.threadId].sort());
  } finally {
    await fixture.close();
  }
}, 180_000);

it("on a server, keeps a private chat's work out of a room turn", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
  const env = fixture.auth!.env;
  const post = async (path: string, body: unknown) => {
    const response = await fixtureFetch(fixture.info.url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, fixture.auth!);
    const result = await response.json() as { group: { id: string } };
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

    const { group } = await post("/api/groups", { name: "Standup", memberIds: [lead.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } } });
    await post(`/api/groups/${group.id}/messages`, { text: "Lead, what did you do today?" });
    await expect.poll(() => given().includes("Reply to the conversation above as"), { timeout: 30_000 }).toBe(true);
    await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
    expect(given()).not.toContain("Your recent work");
    expect(given()).not.toContain("PRIVATE_SEPTEMBER_INVOICES");
  } finally {
    await fixture.close();
  }
}, 180_000);
