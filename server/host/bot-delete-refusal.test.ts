// The owner's delete is judged on another person's notes the moment the PUT that wrote them has answered, before the
// journal row reaches the disk (2026-12-18-05).
import { afterEach, describe, expect, it } from "vitest";

import { layerId, memberAudience } from "../audience.ts";
import { flushMemoryJournal, journalMemoryWrite, resetMemoryJournalState } from "../memory-journal.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import { createBotDeleteRefusal } from "./bot-delete-refusal.ts";

afterEach(resetMemoryJournalState);

const session = (email: string): RequestAuth => ({
  kind: "session", via: "cookie", scopes: ["client"],
  session: { id: email, email } as SessionRecord,
  principal: { personId: email, profile: { id: "member", kind: "member" } as never, permissions: new Set(), credential: "browser" },
});

describe("the owner's delete of their own bot", () => {
  it("is refused once another person's note is accepted, while its journal row is still on its way to the disk", async () => {
    const botId = `refusal-bot-${process.pid}-${Date.now()}`;
    const ana = session("ana@example.test"), bia = session("bia@example.test");
    const owner = personKey((ana as { session: SessionRecord }).session);
    const refusal = createBotDeleteRefusal({
      perPerson: true,
      store: () => ({ bot: () => ({ id: botId, threadId: "t-own", createdBy: owner }), tasks: () => [], groups: [], messagesFor: () => [] }) as never,
      audienceOf: () => memberAudience(owner),
      roomViewers: () => [],
      routines: () => [],
      routineHome: () => null,
      webhooks: () => [],
    });
    expect(refusal(ana, botId)).toBeNull();

    const layer = layerId(botId, memberAudience(personKey((bia as { session: SessionRecord }).session)));
    journalMemoryWrite(layer, "MEMORY.md", "Bia prefers short answers.", { actor: "person", via: "ui" });
    expect(refusal(ana, botId)).toMatchObject({ errorKey: "serverError.bot.usedByOthers" });
    await flushMemoryJournal(layer);
    expect(refusal(ana, botId)).toMatchObject({ errorKey: "serverError.bot.usedByOthers" });
  });
});
