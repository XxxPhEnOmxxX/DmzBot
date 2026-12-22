// Whose name a change made through a bot, and its Undo, runs under for the admin activity log (2026-12-17-20).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { z } from "zod";

import { adminActorScope, type AdminActor } from "../admin-activity.ts";
import { withDecisionActor, type DecisionActor } from "../decision-log.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createAppSettings } from "./host.ts";
import type { SettingEntry } from "./registry.ts";

const dataDir = mkdtempSync(join(tmpdir(), "dmz-audit-actor-"));
afterAll(() => removeTempDir(dataDir));

const person = (name: string): DecisionActor => ({ kind: "session", sessionId: "", userId: name, label: name });

function fixture(asker: DecisionActor | undefined) {
  let value = "one";
  const actors: (AdminActor | undefined)[] = [];
  const messages: { id: string; card?: { requestId: string } }[] = [];
  const entry = {
    id: "general.fixture", label: "Fixture", help: "", where: "general", synonyms: [], tier: "safe", allowed: "text", value: z.string(),
    current: () => value, read: () => value,
    write: async (next: string) => { actors.push(adminActorScope.getStore()?.actor); value = next; return null; },
  } as unknown as SettingEntry;
  const host = createAppSettings({
    dataDir, entries: [entry], turnOwner: () => null, language: () => undefined, connectorThread: () => null,
    requestCredential: async () => ({ status: 500, body: {} }),
    store: {
      bot: () => ({ id: "kiwi", name: "Kiwi" }), messagesFor: () => messages,
      appendMessage: (_thread: string, message: object) => { messages.push({ id: `m${messages.length}`, ...message }); },
      patchMessage: () => {},
    } as never,
    server: { refusal: () => null, shows: () => true, decidedBy: () => asker, ownBot: () => null, asker: () => "ana", person: () => "ana" },
  });
  const set = () => host.handle({ action: "set", id: "general.fixture", value: "two" }, { botId: "kiwi", threadId: "t", generation: "g" });
  const undo = () => host.undo({ threadId: "t", requestId: messages.at(-1)!.card!.requestId, may: () => true, person: "beto" });
  return { actors, set, undo };
}

it("puts the change down to who asked the bot, and the Undo down to who clicked it", async () => {
  const { actors, set, undo } = fixture(person("ana"));
  expect((await set()).status).toBe(200);
  expect(await withDecisionActor(person("beto"), undo)).toMatchObject({ state: "undone" });
  expect(actors).toEqual([person("ana"), person("beto")]);
});

it("names nobody when nobody is known", async () => {
  const { actors, set, undo } = fixture(undefined);
  expect((await set()).status).toBe(200);
  expect(await undo()).toMatchObject({ state: "undone" });
  expect(actors).toEqual([undefined, undefined]);
});
