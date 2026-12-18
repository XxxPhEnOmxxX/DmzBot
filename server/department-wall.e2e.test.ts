import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { handleToolCall } from "../scripts/mcp-server.ts";
import { departmentBotsOn } from "./testing/index-fixture.ts";
import { PRIVATE_CHAT_ROOM_WRITE } from "./host/room-access.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";

const CAPABILITY_KEY = "department-wall-internal-capability";

it("hands work across departments only through their Chiefs, refuses the rest by naming the Chief, and leaves rooms alone", async () => {
  const session = await launchVerificationServer({ ...process.env, DMZ_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY }, undefined, undefined, undefined, { scripted: true }, undefined, undefined, undefined, undefined, { serverMode: true });
  const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  const api = async (path: string, body?: unknown, method = "POST") => {
    const answer = await session.api!(body === undefined ? "GET" : method, path, body);
    if (answer.status >= 300) throw new Error(`${method} ${path}: ${answer.status} ${JSON.stringify(answer.body)}`);
    return answer.body;
  };
  const tool = (name: string, args: Record<string, unknown>) => handleToolCall(name, args, (path, options) => api(path, options?.body ? JSON.parse(String(options.body)) : undefined, options?.method)) as Promise<any>;
  try {
    // Each department's Chief is nobody's, so it answers for its department (shared/bot-owner.ts, chiefScope).
    const starter = (await api("/api/bots")).bots.find((candidate: any) => candidate.name === "Fixture Starter");
    const [atlas, scout, sage, finder] = await departmentBotsOn({ url: session.info.url, api: session.api!, capabilityKey: CAPABILITY_KEY },
      starter.id, "Atlas", "Scout", "Sage", "Finder");
    for (const [made, section, chief] of [[atlas, "Engineering", true], [scout, "Engineering", false], [sage, "Research", true], [finder, "Research", false]] as const) {
      await api(`/api/bots/${made.id}`, { section, ...(chief ? { chiefOfStaff: true, acknowledgePeerScope: true } : {}) }, "PATCH");
    }
    // A person has no main conversation on a bot nobody owns: each bot the person writes to gets one.
    const conversation = new Map<string, string>();
    for (const one of [atlas, scout]) conversation.set(one.id, (await api(`/api/bots/${one.id}/tasks`, { title: "Research" })).task.threadId);
    const planPath = join(session.info.dataDir, "room-plan.json");
    const plan: Record<string, any> = { [atlas.id]: { reply: "Atlas here" }, [sage.id]: { reply: "Sage here" }, [finder.id]: { reply: "Found it" }, [scout.id]: { reply: "Done" } };
    const turns = (): any[] => { try { return readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line)); } catch { return []; } };
    const handTo = async (from: any, to: any, ok: boolean, extra: Record<string, unknown> = {}) => {
      plan[from.id] = { steps: [{ ...(ok ? {} : { expectError: true }), arguments: { bot_ids: [to.id], message: "Find the public pricing pages", ...extra } }], reply: "Sent" };
      writeFileSync(planPath, JSON.stringify(plan));
      const before = turns().length;
      await cli("send", "--bot", from.id, "--task", conversation.get(from.id)!, "--text", "Get this researched");
      expect((await cli("wait", "--bot", from.id, "--task", conversation.get(from.id)!, "--timeout", "30")).status).toBe("settled");
      const turn = turns().slice(before).find((one: any) => one.botId === from.id && one.evidence?.some((entry: any) => entry.step));
      if (!turn) throw new Error(JSON.stringify(turns().slice(before).map((one: any) => [one.botId, one.turnIndex, one.resumed, one.unplanned])));
      return { text: turn.evidence.find((entry: any) => entry.step).response.result.content[0].text as string, system: String(turn.system ?? "") };
    };
    const reached = (to: any) => readHandoffs(session.info.dataDir).some((node: any) => node.parentId && node.botId === to.id);
    writeFileSync(planPath, JSON.stringify(plan));

    const saved = await api("/api/sidebar-sections/coordination", { enabled: false, mode: "all", reach: "chiefs" }, "PUT");
    expect(saved.coordination.reach).toBe("chiefs");

    const specialist = await handTo(scout, finder, false);
    expect(specialist.text).toBe("Finder is in Research, and departments on this team reach each other through their Chiefs, so nothing was sent. Hand it to Atlas instead, who is in charge of Engineering, and say what you need from Research.");
    expect(specialist.system).toContain("hand work for another department to Atlas, who is in charge of Engineering");
    expect(reached(finder)).toBe(false);

    expect((await handTo(atlas, finder, false)).text).toContain("Hand it to Sage instead, who is in charge of Research");
    await handTo(atlas, sage, true);
    expect(reached(sage)).toBe(true);

    const room = (await tool("create_channel", { name: "Pricing", member_ids: [scout.id, finder.id] })).channel;
    const theirs = (await tool("create_channel", { name: "Research desk", member_ids: [sage.id, finder.id] })).channel;
    // From the person's private conversation nothing goes into a room, whoever the teammate is (server/host/room-access.ts).
    const posted = async (id: string) => (await api(`/api/threads/${id}/messages`)).messages.length as number;
    const before = await posted(room.activeTaskId);
    expect((await handTo(scout, finder, false, { group_id: room.id })).text).toContain(PRIVATE_CHAT_ROOM_WRITE);
    expect(await posted(room.activeTaskId)).toBe(before);
    expect(reached(finder)).toBe(false);

    // Asked in the room itself, the wall leaves a hand-off between its own members alone.
    const inRoom = async (to: any, ok: boolean, groupId: string) => {
      plan[scout.id] = { steps: [{ ...(ok ? {} : { expectError: true }), arguments: { bot_ids: [to.id], message: "Find the public pricing pages", group_id: groupId } }], reply: "Sent" };
      writeFileSync(planPath, JSON.stringify(plan));
      const seen = turns().length;
      await cli("send-channel", "--channel", room.id, "--text", "@Scout Get this researched");
      expect((await cli("wait", "--channel", room.id, "--timeout", "30")).status).toBe("settled");
      return turns().slice(seen).find((one: any) => one.botId === scout.id && one.evidence?.some((entry: any) => entry.step))
        .evidence.find((entry: any) => entry.step).response.result.content[0].text as string;
    };
    expect((await inRoom(finder, false, theirs.id))).toContain("Hand it to Atlas instead");
    await inRoom(finder, true, room.id);
    expect(reached(finder)).toBe(true);

    const older = await api("/api/sidebar-sections/coordination", { enabled: false, mode: "all" }, "PUT");
    expect(older.coordination.reach).toBe("chiefs");

    await api("/api/sidebar-sections/coordination", { enabled: false, mode: "all", reach: "closed" }, "PUT");
    expect((await handTo(atlas, sage, false)).text).toContain("this team's departments don't hand work to each other");

    await api("/api/sidebar-sections/coordination", { enabled: false, mode: "all", reach: "open" }, "PUT");
    const open = await handTo(scout, finder, true);
    expect(open.system).not.toContain("through their Chiefs");
  } finally {
    await session.close();
  }
}, 120_000);
