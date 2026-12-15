// The audience rule in the bot box: what a turn's box may write, by the conversation's audience
// (team-box-scope.linux.test.ts runs it in a real box where one can run).
import { describe, expect, it } from "vitest";

import { threadAudienceFrom } from "../audience.ts";
import { botConversations, createTeamBoxScope } from "./team-box-scope.ts";

const BOT = "bot-scout";
const bots = [{ id: BOT, threadId: "main", tasks: [{ threadId: "mira-1" }, { threadId: "mira-2" }, { threadId: "ben-1" }, { threadId: "team-1" }] }];
const starters = new Map([["mira-1", "p_mira"], ["mira-2", "p_mira"], ["ben-1", "p_ben"], ["team-1", "nobody"], ["main", "nobody"], ["mira-new", "p_mira"]]);
const store = { groupByThread: (threadId: string) => (threadId === "room-1" ? { id: "g1" } : undefined), bots };
const audienceOf = (threadId: string) => threadAudienceFrom({ room: store.groupByThread(threadId)?.id, starter: starters.get(threadId), markers: new Set(["nobody"]) });

describe("the Team Cloud's box scope", () => {
  const scope = createTeamBoxScope({ audienceOf, bots: () => bots });

  it("keeps the team's folder read-only for every turn that is not the team's", () => {
    expect(scope({ threadId: "main", botId: BOT, sharedProcess: false })).toEqual({ teamReadOnly: false });
    expect(scope({ threadId: "team-1", botId: BOT, sharedProcess: false })).toEqual({ teamReadOnly: false });
    expect(scope({ threadId: "mira-1", botId: BOT, sharedProcess: false })).toEqual({ teamReadOnly: true });
    expect(scope({ threadId: "room-1", botId: null, sharedProcess: false })).toEqual({ teamReadOnly: true });
  });

  it("gives a shared process its own audience's conversations, the team's read-only, and never another person's", () => {
    expect(scope({ threadId: "mira-1", botId: BOT, sharedProcess: true })?.threads).toEqual({ rw: ["mira-1", "mira-2"], ro: ["main", "team-1"] });
    expect(scope({ threadId: "team-1", botId: BOT, sharedProcess: true })?.threads).toEqual({ rw: ["main", "team-1"], ro: [] });
    expect(scope({ threadId: "ben-1", botId: BOT, sharedProcess: true })?.threads).toEqual({ rw: ["ben-1"], ro: ["main", "team-1"] });
    expect(scope({ threadId: "mira-new", botId: BOT, sharedProcess: true })?.threads, "a conversation the store has not listed yet is still its own")
      .toEqual({ rw: ["mira-1", "mira-2", "mira-new"], ro: ["main", "team-1"] });
    expect(botConversations(bots, "bot-gone")).toEqual([]);
  });

  it("gives every turn the team's shared folder as the host says, whatever its audience", () => {
    const withFiles = createTeamBoxScope({ audienceOf, bots: () => bots,
      teamFiles: (botId) => ({ source: "/data/team-files", write: botId === BOT }) });
    expect(withFiles({ threadId: "mira-1", botId: BOT, sharedProcess: false })).toEqual({ teamReadOnly: true, teamFiles: { source: "/data/team-files", write: true } });
    expect(withFiles({ threadId: "main", botId: "bot-other", sharedProcess: false })).toEqual({ teamReadOnly: false, teamFiles: { source: "/data/team-files", write: false } });
  });
});
