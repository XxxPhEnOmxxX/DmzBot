// What became of a teammate's approval, told to the Chief that delegated the work, on the server mode. The other walks
// through a bot's independent conversations (2026-12-18-02) are independent-threads-{handoffs,lifecycle,security,unattended}.e2e.test.ts.
import { rmSync, writeFileSync } from "node:fs";
import { type Socket } from "node:net";
import { join } from "node:path";
import { expect, it } from "vitest";

import { ask, claudeModels, internal, launched, launchGated, ok, release } from "./testing/independent-fixture.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

it("tells the Chief what became of each teammate approval, and that an unanswered one did not run", async () => {
  const session = await launchGated();
  const sockets: Socket[] = [];
  try {
    const api = session.api!;
    const models = await claudeModels(session);
    expect(models.length).toBeGreaterThanOrEqual(2);
    const chief = (await ok(api, "POST", "/api/bots", withOnly({ name: "Release Chief", modelSelection: { instanceId: "claude", model: models[0] } }, "teamwork"))).bot;
    const peer = (await ok(api, "POST", "/api/bots", withOnly({ name: "Release Peer", modelSelection: { instanceId: "claude", model: models[1] } }, "teamwork"))).bot;
    await ok(api, "PATCH", `/api/bots/${peer.id}`, { approvalMode: "ask" });
    await ok(api, "POST", `/api/bots/${chief.id}/messages`, { threadId: chief.threadId, text: "Ask the reviewer to run the release checks, then report back." });
    const token = (await launched(session, models[0]!)).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
    const sent = await internal(session, token, "POST", "/api/internal/coordinate-bots", {
      botIds: [peer.id], message: "RELEASE_CHECKS: run the release checks.",
    });
    expect(sent.status).toBe(200);
    const requestId = sent.body.receipts[0].requestId;
    const handoff = () => readHandoffs(session.info.dataDir).find((node) => node.id === requestId);
    const workThread: string = handoff()!.threadId;
    release(session, models[0]!);
    const thread = async (id: string) => (await ok(api, "GET", `/api/threads/${id}/messages?limit=100`)).messages as any[];
    const card = async (id: string) => (await thread(workThread)).find((message) => message.card?.requestId === id);
    const chiefChips = async () => (await thread(chief.threadId))
      .filter((message) => message.kind === "activity" && message.from?.botId === peer.id && message.threadRef?.threadId === workThread && message.tool && !message.roomRequest)
      .map((message) => [message.tool.name, message.tool.ok]);

    const denied = await ask(session, sockets, models[1]!, "denied-approval", { command: "git push --force" });
    await expect.poll(async () => Boolean(await card("denied-approval"))).toBe(true);
    await expect.poll(async () => (await chiefChips()).map(([name]) => name)).toEqual(["Waiting on your approval in @Release Peer"]);
    await ok(api, "POST", `/api/threads/${workThread}/respond`, { requestId: "denied-approval", behavior: "deny" });
    await expect.poll(() => denied.some((answer) => answer.id === "denied-approval" && answer.behavior === "deny")).toBe(true);
    await expect.poll(chiefChips).toEqual([["@Release Peer's request was denied", false]]);

    const expiry = join(session.info.dataDir, "expire-approvals");
    const expire = async (answers: any[], id: string) => {
      writeFileSync(expiry, "expire");
      await expect.poll(() => answers.find((answer) => answer.id === id)).toMatchObject({ behavior: "deny", message: expect.stringContaining("nobody answered this permission request in time") });
      rmSync(expiry, { force: true });
    };
    const unanswered = await ask(session, sockets, models[1]!, "unanswered-approval", { command: "npm run release-check" });
    await expect.poll(async () => Boolean(await card("unanswered-approval"))).toBe(true);
    expect((await chiefChips()).at(-1)![0]).toBe("Waiting on your approval in @Release Peer");
    await expire(unanswered, "unanswered-approval");
    expect((await card("unanswered-approval")).card).toMatchObject({ answered: "deny", dismissed: true });
    await expect.poll(chiefChips).toEqual([
      ["@Release Peer's request was denied", false],
      ["Nobody answered @Release Peer's approval in time — that step did not run", false],
    ]);

    // An approval nobody answered does not poison the next ask for the same step: it gets its own card, and the person's allow reaches it.
    const lint = await ask(session, sockets, models[1]!, "lint-approval", { command: "npm run lint" });
    await expect.poll(async () => Boolean(await card("lint-approval"))).toBe(true);
    await expire(lint, "lint-approval");
    const retried = await ask(session, sockets, models[1]!, "lint-retry", { command: "npm run lint" });
    await expect.poll(async () => Boolean(await card("lint-retry"))).toBe(true);
    await ok(api, "POST", `/api/threads/${workThread}/respond`, { requestId: "lint-retry", behavior: "allow" });
    await expect.poll(() => retried.find((answer) => answer.id === "lint-retry")).toMatchObject({ behavior: "allow" });
    await expect.poll(chiefChips).toEqual([
      ["@Release Peer's request was denied", false],
      ["Nobody answered @Release Peer's approval in time — that step did not run", false],
      ["Nobody answered @Release Peer's approval in time — that step did not run", false],
      ["@Release Peer got your approval", true],
    ]);

    release(session, models[1]!);
    await expect.poll(() => handoff()?.status, { timeout: 20_000 }).toBe("waiting");
    const question = handoff()!.question ?? "";
    expect(question).toContain("“Bash: npm run release-check”");
    expect(question).not.toContain("git push");
    expect(question).not.toContain("npm run lint");
    await expect.poll(async () => (await thread(workThread))
      .some((message) => message.card?.requestId?.startsWith("needs-input-") && message.card.options?.includes("Try again"))).toBe(true);
    await expect.poll(async () => (await thread(chief.threadId))
      .some((message) => message.tool?.name?.includes("needs your input") && message.tool.name.includes("npm run release-check"))).toBe(true);
  } finally {
    for (const socket of sockets) socket.destroy();
    await session.close();
  }
}, 90_000);
