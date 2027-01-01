// On a fake WhatsApp: a voice note in a group wakes nobody, and the number that is out past the term or signed out wakes the bot on call once.
// A real server with a fake engine; what they share is in testing/messenger-triggers-groups.ts (2026-12-27-99).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";

import { FELL, groupStage, HELD, LEAK, quiet, RESIDENT, SAID, WAIT, whatsappService } from "./testing/messenger-triggers-groups.ts";

type Any = Record<string, any>;

describe.each([{ service: "a fake WhatsApp", start: whatsappService }])("the examples of a group, on $service", ({ start }) => {
  const stage = groupStage(start);

  it("takes a voice note said in the group and wakes nobody by it, whatever it says", async () => {
    const { server, service, answered, group, hold, working, over, works, tail } = stage;
    await answered("PUT", "/api/config", { tts: { provider: "fish", voice: "voice-synthetic" } });
    const building = await group("follows", "act", ["media"]);
    await building.on({ kind: "word", name: "Leaks", groups: [building.group], words: [LEAK], instructions: `${HELD}: register the occurrence.` }, ["write"]);
    await stage.known(building);
    const waiting = () => { const db = new DatabaseSync(join(stage.dataDir, "messengers.db"), { readOnly: true }); try { return Number(db.prepare("SELECT count(*) AS n FROM trigger_events").get()!.n); } finally { db.close(); } };
    hold();
    const note = await service.voice!.says(RESIDENT, `${LEAK} in flat 302`);
    await vi.waitFor(() => { expect(service.voice!.taken(note), tail()).toBe(true); }, WAIT);
    // Past the minute what is said is joined for.
    await new Promise((resolve) => setTimeout(resolve, 75_000));
    expect([waiting(), works(), service.voice!.asked(), existsSync(server.dumpPath)], "nothing written down, nothing waiting, no work").toEqual([0, 0, 0, false]);
    // The same word written by the same person does wake the bot.
    service.says(building.id, RESIDENT, `${LEAK} in flat 302, ${SAID}`);
    await working([SAID]);
    await over();
    expect(works()).toBe(1);
    // And the voice service was there to be asked: a note to the bot alone is written down.
    await service.voice!.says(RESIDENT, "a note to the bot alone", "direct");
    await vi.waitFor(() => { expect(service.voice!.asked(), tail()).toBe(1); }, WAIT);
  }, 400_000);

  it.each([
    { fell: "is out past the term", how: "out" as const, why: "has been out for ten minutes" },
    { fell: "is signed out by the service", how: "signed-out" as const, why: "signed the channel out" },
  ])("has the bot on call open the task once when the number $fell", async ({ how, why }) => {
    const { server, service, bot, answered, apply, calls, over, works, tail } = stage;
    await apply({ op: "add_channel", kind: service.kind, name: "Front", place: { at: "company" }, bot: { bot } });
    const made = ((await answered("GET", "/api/messengers")).channels as Any[])[0]!, id = made.id as string;
    const read = async () => (await answered("GET", `/api/messengers/${id}`)) as Any;
    await answered("POST", `/api/messengers/${id}/connect`, { revision: made.revision, fields: service.fields, accept: true });
    await service.pairs!(answered, id);
    await vi.waitFor(async () => { expect(await read(), tail()).toMatchObject({ state: "on" }); }, WAIT);
    await apply({ op: "add_trigger", link: made.links[0].id, trigger: { kind: "down", name: "Fell", instructions: `${FELL}: open a task.` } });
    const { id: one, revision } = (await read()).links[0].triggers[0] as Any;
    await apply({ op: "turn_trigger", trigger: one, revision, on: true, mandate: { classes: ["write"], native: "refused", outside: "refuse" } });
    await vi.waitFor(async () => { expect((await read()).links[0].triggers[0], tail()).toMatchObject({ state: "on" }); }, WAIT);
    await server.restart((folder) => { stage.dataDir = folder; });
    await vi.waitFor(async () => { expect(await read(), tail()).toMatchObject({ state: "on" }); }, WAIT);
    service.falls!(how);
    await vi.waitFor(() => { expect(calls(), tail()).toMatchObject({ name: "open_occurrence", arguments: { where: FELL } }); }, WAIT);
    await over();
    expect(readFileSync(server.dumpPath, "utf8")).toContain(why);
    await quiet();
    service.back!();
    await quiet();
    expect(works()).toBe(1);
    expect(((await answered("GET", "/api/inbox")).rows as { text: string }[]).filter(({ text }) => text.includes("Front")), "who looks after it is told, once").toHaveLength(1);
  }, 280_000);
});
