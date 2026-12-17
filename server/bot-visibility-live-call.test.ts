import { describe, expect, it } from "vitest";
import { frameForMember, VisibleSet, type FrameContext, type StreamSeen, type Viewer } from "./bot-visibility.ts";

const ADA: Viewer = { kind: "member", email: "ada@example.test" };
const BOB: Viewer = { kind: "member", email: "bob@example.test" };
/** Only Ada may see this bot. */
const BOT = { id: "hr", threadId: "t-hr", visibility: { people: ["ada@example.test"] }, tasks: [{ threadId: "t-hr" }] };

/** Someone else's bot: a member's view is then a filtered one, with or without the call's bot. */
const THEIRS = { id: "adm", threadId: "t-adm", visibility: "admins", tasks: [{ threadId: "t-adm" }] };
const ctx = (viewer: Viewer, bots: (typeof BOT)[] = [BOT]): FrameContext =>
  ({ visible: new VisibleSet([...bots, THEIRS], [], viewer), freshBot: () => undefined, freshGroup: () => undefined, webhook: () => undefined });
const stream = (): StreamSeen => ({ bots: new Set(), groups: new Set() });
const frame = (status: string, callId = "c1") =>
  ({ kind: "live.call", botId: BOT.id, threadId: BOT.threadId, call: { callId, botId: BOT.id, threadId: BOT.threadId, status } });
/** The bot, or only the call's conversation, is gone by the time the call's end is sent. */
const afterwards: [string, (typeof BOT)[]][] = [
  ["the bot", []],
  ["the conversation", [{ ...BOT, threadId: "t-hr-2", tasks: [{ threadId: "t-hr-2" }] }]],
];

describe("a live call's frames to a member", () => {
  it.each(afterwards)("sends its end to the stream that was receiving it after %s is gone", (_what, bots) => {
    const seen = stream();
    expect(frameForMember(frame("live"), ctx(ADA), seen)).toEqual(frame("live"));
    const gone = ctx(ADA, bots);
    expect(frameForMember(frame("ending"), gone, seen)).toEqual(frame("ending"));
    expect(frameForMember(frame("ended"), gone, seen)).toEqual(frame("ended"));
  });

  it("sends nothing to someone who never saw the call", () => {
    const owner = stream(), other = stream();
    frameForMember(frame("live"), ctx(ADA), owner);
    expect(frameForMember(frame("live"), ctx(BOB), other)).toBeUndefined();
    for (const status of ["ending", "ended"]) expect(frameForMember(frame(status), ctx(BOB, []), other)).toBeUndefined();
  });

  it("sends nothing to a stream that connected after the bot was gone", () => {
    for (const status of ["ending", "ended"]) expect(frameForMember(frame(status), ctx(ADA, []), stream())).toBeUndefined();
  });

  it("does not carry a call over to a new connection of the same person", () => {
    const before = stream(), after = stream();
    frameForMember(frame("live"), ctx(ADA), before);
    expect(frameForMember(frame("ended"), ctx(ADA, []), after)).toBeUndefined();
  });

  it("lets only the end of that call through, once", () => {
    const seen = stream();
    frameForMember(frame("live"), ctx(ADA), seen);
    const gone = ctx(ADA, []);
    expect(frameForMember(frame("live"), gone, seen)).toBeUndefined();
    expect(frameForMember(frame("ended", "c2"), gone, seen)).toBeUndefined();
    expect(frameForMember(frame("ended"), gone, seen)).toBeDefined();
    expect(frameForMember(frame("ended"), gone, seen)).toBeUndefined();
  });
});
