import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-dmz.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { readRegistry, writeRegistry } from "./testing/registry.ts";

// In server mode, as the seeded owner. GET /api/bots leaves out a department with no bot in it, so the empty departments are read from
// GET /api/sidebar-sections, which lists every department the person may see.
it("retains empty teams, moves existing bots, and keeps legacy imports additive through restart", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const { url, dataDir, logPath } = fixture.info;
  const evidence: unknown[] = [{ fixture: fixture.info }];
  let restarted: ChildProcess | undefined;
  const api = async (path: string, method = "GET", body?: unknown, status = 200) => {
    const answer = await fixture.api!(method, path, body);
    const result = answer.body as Record<string, any>;
    evidence.push({ path, method, body, status: answer.status, result });
    expect(answer.status, JSON.stringify(result)).toBe(status);
    return result;
  };
  const sections = async () => (await api("/api/sidebar-sections")).sections as string[];
  const control = async (...args: string[]) => {
    const result = await runControlDmz(args, { env: fixture.auth!.env });
    evidence.push({ command: args, result });
    return result;
  };
  try {
    // The script token cannot set a department (an admin's to set); the owner's session does, after the bot is made.
    const inSection = async (name: string, section: string) => {
      const made = (await control("new-bot", "--name", name) as any).bot;
      await api(`/api/bots/${made.id}`, "PATCH", { section });
      return made;
    };
    const a = await inSection("Fixture researcher", "Research");
    const b = await inSection("Fixture engineer", "Engineering");
    const messages = async () => (await control("messages", "--bot", a.id, "--limit", "10") as { messages: unknown[] }).messages;
    await control("send", "--bot", a.id, "--text", "Remember the original fixture conversation.");
    expect(await control("wait", "--bot", a.id, "--timeout", "30")).toMatchObject({ status: "settled" });
    const transcript = await messages();
    await api("/api/sidebar-sections", "POST", { name: "Delivery" });
    await api("/api/sidebar-sections", "POST", { name: "Untouched empty", botIds: [] });
    expect(await sections()).toEqual(expect.arrayContaining(["Research", "Engineering", "Delivery", "Untouched empty"]));
    await api("/api/section-context?section=Delivery", "PUT", { text: "Finish research before engineering." });
    const moved = await api("/api/sidebar-sections", "POST", { name: "Delivery", botIds: [a.id, b.id] });
    expect(moved.bots.map((bot: any) => bot.id)).toEqual([a.id, b.id]);
    expect(moved.bots.every((bot: any) => bot.section === "Delivery")).toBe(true);
    expect(await messages()).toEqual(transcript);
    await api("/api/sidebar-sections?section=Delivery", "PATCH", { name: "Renamed" });
    const renamed = await api("/api/bots?messages=0");
    expect(renamed.bots.filter((bot: any) => [a.id, b.id].includes(bot.id)).every((bot: any) => bot.section === "Renamed")).toBe(true);
    expect((await api("/api/section-context?section=Renamed")).text).toBe("Finish research before engineering.");
    expect(await messages()).toEqual(transcript);
    await api("/api/sidebar-sections?section=Renamed", "PATCH", { name: "Delivery" });
    const edited = await api("/api/sidebar-sections?section=Delivery", "PUT", { addBotIds: [], removeBotIds: [b.id] });
    expect(edited.bots.find((bot: any) => bot.id === b.id).section).toBeUndefined();
    await api("/api/sidebar-sections?section=Delivery", "PUT", { addBotIds: [a.id], removeBotIds: [b.id] }, 409);
    await api("/api/sidebar-sections?section=Delivery", "PUT", { addBotIds: ["missing"], removeBotIds: [a.id] }, 404);
    await api("/api/sidebar-sections?section=Delivery", "PUT", { addBotIds: [b.id], removeBotIds: [] });
    expect(await messages()).toEqual(transcript);
    await api("/api/sidebar-sections", "POST", { name: "", botIds: [a.id, b.id] });
    expect(await sections()).toContain("Delivery");
    await api("/api/sidebar-sections?section=Delivery", "PATCH", { name: "Launch" });
    expect((await api("/api/section-context?section=Launch")).text).toBe("Finish research before engineering.");
    await api("/api/sidebar-sections?section=Launch", "PATCH", { name: "Untouched empty" }, 409);

    const imported = await api("/api/teams/import?mode=add", "POST", {
      format: "dmzbot.team", version: 2, team: { name: "Launch", members: [
        { key: "writer", name: "Fixture writer", appearance: { color: "purple" } },
      ] },
    }, 201);
    expect(imported.bots[0].section).toBe("Launch 2");
    expect(imported.bots[0].id).not.toBe(a.id);
    expect((await api("/api/section-context?section=Launch")).text).toBe("Finish research before engineering.");
    expect(await messages()).toEqual(transcript);

    await api(`/api/bots/${imported.bots[0].id}`, "PATCH", { hidden: true });
    await api("/api/sidebar-sections?section=Launch%202", "DELETE");
    expect((await api("/api/bots?messages=0")).bots.find((bot: any) => bot.id === imported.bots[0].id)).toMatchObject({ hidden: true });
    expect((await api("/api/bots?messages=0")).bots.find((bot: any) => bot.id === imported.bots[0].id).section).toBeUndefined();
    expect(await messages()).toEqual(transcript);
    await api("/api/sidebar-sections?section=missing", "DELETE", undefined, 404);

    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const env = verificationServerEnvironment({ ...process.env, FAKE_CLAUDE_MODE: "happy" }, dataDir, Number(new URL(url).port), { serverMode: true });
    const restartFixture = async () => {
      const log = openSync(logPath, "a", 0o600);
      restarted = spawn(process.execPath, verificationServerArgs(env), { cwd: join(import.meta.dirname, ".."), env, stdio: ["ignore", log, log] });
      closeSync(log);
      await expect.poll(async () => {
        if (restarted?.exitCode !== null) throw new Error(readFileSync(logPath, "utf8"));
        return fixture.api!("GET", "/api/health").then(answer => answer.status === 200).catch(() => false);
      }, { timeout: 15_000, interval: 150 }).toBe(true);
    };
    await restartFixture();
    const state = await api("/api/bots?messages=0");
    const afterRestart = await sections();
    expect(afterRestart).toEqual(expect.arrayContaining(["Research", "Engineering", "Launch", "Untouched empty"]));
    expect(afterRestart).not.toContain("Delivery");
    expect(afterRestart).not.toContain("Launch 2");
    expect(state.bots.find((bot: any) => bot.id === a.id).section).toBeUndefined();
    expect((await api("/api/section-context?section=Launch")).text).toBe("Finish research before engineering.");
    expect(await messages()).toEqual(transcript);
    await api("/api/sidebar-sections?section=Launch", "DELETE");
    await api("/api/section-context?section=Launch", "GET", undefined, 404);
    expect(readFileSync(logPath, "utf8")).not.toMatch(/ReferenceError|store: change listener threw/);

    const room = (await control("new-channel", "--name", "Recovery room", "--members", a.id) as any).channel;
    await control("send-channel", "--channel", room.id, "--text", "Keep this group conversation through recovery.");
    expect(await control("wait", "--channel", room.id, "--timeout", "30")).toMatchObject({ status: "settled" });
    const roomMessages = (await control("messages", "--channel", room.id, "--limit", "10") as any).messages;
    await waitForExit(restarted, { signal: "SIGTERM" });
    const legacyBots = readRegistry(dataDir).bots;
    const legacyGroups = readRegistry(dataDir).rooms;
    const legacyBot = legacyBots.find((bot: any) => bot.id === a.id);
    const legacyGroup = legacyGroups.find((group: any) => group.id === room.id);
    delete legacyBot.tasks; delete legacyBot.soulHash; legacyBot.section = "Recovered bot team";
    delete legacyGroup.tasks; delete legacyGroup.defaultResponder; legacyGroup.section = "Recovered group team";
    writeRegistry(dataDir, { bots: legacyBots });
    writeRegistry(dataDir, { rooms: legacyGroups });
    const malformed = '{"version":1,"contexts":';
    const registryFile = join(dataDir, "section-contexts.json");
    writeFileSync(registryFile, malformed);
    await restartFixture();
    const recovered = await api("/api/bots?messages=0");
    expect(recovered.bots.find((bot: any) => bot.id === a.id)).toMatchObject({ section: "Recovered bot team", tasks: [{ threadId: a.activeTaskId }] });
    expect(recovered.groups.find((group: any) => group.id === room.id)).toMatchObject({ section: "Recovered group team", defaultResponder: { kind: "member", botId: a.id } });
    expect(await messages()).toEqual(transcript);
    expect((await control("messages", "--channel", room.id, "--limit", "10") as any).messages).toEqual(roomMessages);
    expect(readRegistry(dataDir).bots.find((bot: any) => bot.id === a.id).tasks).toHaveLength(1);
    expect(readRegistry(dataDir).rooms.find((group: any) => group.id === room.id).tasks).toHaveLength(1);
    await api("/api/sidebar-sections", "POST", { name: "Must not overwrite recovery data" }, 500);
    await api("/api/section-context?section=Recovered%20bot%20team", "PUT", { text: "Must not replace the damaged file" }, 500);
    expect(readFileSync(registryFile, "utf8")).toBe(malformed);
    expect(readFileSync(logPath, "utf8")).toContain("[teams] Startup could not register team names");
    evidence.push({ malformedRegistryRestart: true, legacyBotAndGroupMigrated: true, conversationsRetained: true, laterTeamWritesRejected: true });
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
    const evidencePath = `${logPath}.team-lifecycle.json`;
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    expect(existsSync(dataDir)).toBe(false);
    console.info(JSON.stringify({ ...fixture.info, evidencePath, fixtureRemoved: true }));
  }
}, 60_000);
