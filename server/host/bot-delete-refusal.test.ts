// The owner's delete is judged on another person's notes the moment the PUT that wrote them has answered, before the
// journal row reaches the disk (2026-12-18-05).
import { afterEach, describe, expect, it } from "vitest";

import { layerId, memberAudience } from "../audience.ts";
import { flushMemoryJournal, journalMemoryWrite, resetMemoryJournalState } from "../memory-journal.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { createBotDeleteRefusal } from "./bot-delete-refusal.ts";

afterEach(resetMemoryJournalState);

const NOTHING_ELSE = { appTriggers: () => [], channels: () => [], links: () => [], personKeyOf: () => undefined, coordinates: () => false };

const session = (email: string): RequestAuth => ({
  kind: "session", via: "cookie",
  session: { id: email, email } as SessionRecord,
  principal: { personId: email, profile: { id: "member", kind: "member" } as never, permissions: new Set(), credential: "browser" },
});

describe("the owner's delete of their own bot", () => {
  it("is refused once another person's note is accepted, while its journal row is still on its way to the disk", async () => {
    const botId = `refusal-bot-${process.pid}-${Date.now()}`;
    const ana = session("ana@example.test"), bia = session("bia@example.test");
    const owner = personKey((ana as { session: SessionRecord }).session);
    const refusal = createBotDeleteRefusal({
      store: () => ({ bot: () => ({ id: botId, threadId: "t-own", createdBy: owner }), tasks: () => [], groups: [], messagesFor: () => [] }) as never,
      audienceOf: () => memberAudience(owner),
      roomViewers: () => [],
      routines: () => [],
      routineHome: () => null,
      webhooks: () => [],
      ...NOTHING_ELSE,
    });
    expect(refusal(ana, botId)).toBeNull();

    const layer = layerId(botId, memberAudience(personKey((bia as { session: SessionRecord }).session)));
    journalMemoryWrite(layer, "MEMORY.md", "Bia prefers short answers.", { actor: "person", via: "ui" });
    expect(refusal(ana, botId)).toMatchObject({ errorKey: "serverError.bot.usedByOthers" });
    await flushMemoryJournal(layer);
    expect(refusal(ana, botId)).toMatchObject({ errorKey: "serverError.bot.usedByOthers" });
  });
});

describe("a channel that names the bot", () => {
  it("keeps it when another person wrote it, not when the owner did", () => {
    const ana = session("ana@example.test");
    const owner = personKey((ana as { session: SessionRecord }).session);
    const written = (author: string) => createBotDeleteRefusal({
      store: () => ({ bot: () => ({ id: "named", threadId: "t-own", createdBy: owner }), tasks: () => [], groups: [], messagesFor: () => [] }) as never,
      audienceOf: () => memberAudience(owner), roomViewers: () => [], routines: () => [], routineHome: () => null, webhooks: () => [],
      ...NOTHING_ELSE, channels: () => [{ author, slots: { team: { bots: ["named"] } } }],
    })(ana, "named");
    expect(written(owner)).toBeNull();
    expect(written("someone-else")).toMatchObject({ errorKey: "serverError.bot.usedByOthers" });
  });
});

describe("the responsible of the bot's group deleting it", () => {
  it("may, and not a bot outside the group nor a person's own DmzBot", () => {
    const bia = session("bia@example.test");
    const key = personKey((bia as { session: SessionRecord }).session);
    const bots: Record<string, object> = { branch: { id: "branch", unitId: "u1" }, outside: { id: "outside" }, theirs: { id: "theirs", unitId: "u1", defaultBot: { person: "p_x" } } };
    readBotResponsibilityWith((id) => bots[id], (person, unit) => person === key && unit === "u1");
    const refusal = createBotDeleteRefusal({ store: () => ({ bot: (id: string) => bots[id], tasks: () => [], groups: [], messagesFor: () => [] }) as never, audienceOf: () => memberAudience(key), roomViewers: () => [], routines: () => [], routineHome: () => null, webhooks: () => [], ...NOTHING_ELSE });
    expect(refusal(bia, "branch")).toBeNull();
    for (const id of ["outside", "theirs"]) expect(refusal(bia, id)).not.toBeNull();
    readBotResponsibilityWith(() => undefined, () => false);
  });
});
