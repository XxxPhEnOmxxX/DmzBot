import { expect, it } from "vitest";

import { sentOnward } from "./sent-onward.ts";

const work = (botId: string, reply: string, createdAt: number) => ({ botId, reply, createdAt });
const names: Record<string, string> = { bea: "Bea", eve: "Eve [admin]" };

it("names each bot that got work for good since then, once, and none whose work comes back or went for an earlier request", () => {
  const children: Record<string, unknown[]> = {
    first: [work("bea", "none", 40), work("bea", "none", 120), work("cid", "resume", 121)],
    second: [work("bea", "none", 130), work("eve", "none", 131), work("gone", "none", 132)],
  };
  const asked: unknown[] = [];
  const sent = sentOnward({ inThread: (threadId: string, filter: unknown) => { asked.push([threadId, filter]); return [{ id: "first" }, { id: "second" }]; }, children: (id: string) => children[id] } as never, (id) => names[id]);
  // A bot's name is a person's words: its brackets could end the note that quotes it.
  expect(sent("job", 100)).toEqual(["coordinate_bots: Bea", "coordinate_bots: Eve admin", "coordinate_bots: a teammate"]);
  expect(asked).toEqual([["job", { since: 100 }]]);
  expect(sent("job", 200)).toEqual([]);
});
