// A bot's owner who does not read the room it asks in is told in their inbox only, never pointed at the room
// (2026-12-17-07).
import { afterEach, describe, expect, it } from "vitest";

import { BEN, CLEO, key, teamInbox } from "../testing/team-inbox-fixture.ts";

const fixtures: Array<ReturnType<typeof teamInbox>> = [];
afterEach(() => { for (const made of fixtures.splice(0)) made.close(); });

describe("an ask in a room its bot's owner does not read", () => {
  it("is told in the owner's inbox, not in the room", () => {
    const f = teamInbox({ roomPeople: [BEN.email] });
    fixtures.push(f);
    const sent = f.team.route({ kind: "sign-in", botId: "scout", botName: "Scout", threadId: "room-thread", groupId: "room", title: "Scout needs you", body: "Sign in" });
    const inbox = f.inboxOf(CLEO);
    expect(sent).toMatchObject({ forPerson: key(CLEO.email), threadId: inbox.threadId });
    expect(sent).not.toHaveProperty("groupId");
  });
});
