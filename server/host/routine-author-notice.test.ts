// Who else is told that a routine failed (2026-12-17-07): its author, once, and only what they may read.
import { describe, expect, it } from "vitest";

import { tellBotManagers, tellDeferredRun, tellRoutineAuthor } from "./routine-author-notice.ts";

const AUTHOR = "p_anaanaanaanaanaanaanaa", OWNER = "p_oliveoliveoliveoliveo";

function fail(options: { reads?: boolean; active?: boolean; told?: string; createdBy?: string; pausedReason?: string } = {}) {
  const notified: unknown[] = [], delivered: unknown[] = [];
  tellRoutineAuthor({
    isActive: () => options.active ?? true, reads: () => options.reads ?? false,
    notify: (notification) => { notified.push(notification); }, deliver: (to, delivery) => delivered.push({ to, ...delivery }),
  }, {
    routine: { name: "digest", createdBy: "createdBy" in options ? options.createdBy : AUTHOR, ...(options.pausedReason ? { pausedReason: options.pausedReason } : {}) },
    bot: { id: "fox", name: "Fox" } as never, threadId: "run", told: options.told ?? OWNER,
  });
  return { notified, delivered };
}

describe("a failed routine's author", () => {
  it("is pointed at the run's conversation when they read it, and told in their inbox when they do not", () => {
    expect(fail({ reads: true })).toEqual({ notified: [expect.objectContaining({ forPerson: AUTHOR, threadId: "run", body: "digest" })], delivered: [] });
    expect(fail()).toEqual({ notified: [], delivered: [expect.objectContaining({ to: AUTHOR, kind: "notice", text: expect.stringContaining("digest") })] });
  });

  it("is not told twice, nor after a pause, a departure or with no author", () => {
    for (const options of [{ told: AUTHOR }, { pausedReason: "author-lacks-access" }, { active: false }, { createdBy: undefined }]) {
      expect(fail(options), JSON.stringify(options)).toEqual({ notified: [], delivered: [] });
    }
  });
});

describe("a deferred run", () => {
  function defer(kept: boolean, reads = false) {
    const notified: unknown[] = [], delivered: unknown[] = [];
    tellDeferredRun({ isActive: () => true, reads: () => reads, notify: (one) => { notified.push(one); }, deliver: (to, delivery) => delivered.push({ to, ...delivery }) },
      { kept, routine: { name: "digest", createdBy: AUTHOR }, bot: { id: "fox", name: "Fox" } as never, threadId: "main", detail: "digest: target busy for 30 minutes" });
    return { notified, delivered };
  }

  it("of someone else's is told to its author alone, by its name, and not to whoever the chat would give it to", () => {
    const inbox = defer(true);
    expect(inbox.notified).toEqual([]);
    expect(inbox.delivered).toEqual([expect.objectContaining({ to: AUTHOR, notify: "routine-deferred", text: expect.stringContaining("digest") })]);
    expect(JSON.stringify(inbox.delivered)).not.toContain("busy");
    expect(defer(true, true).notified).toEqual([expect.objectContaining({ kind: "routine-deferred", forPerson: AUTHOR })]);
  });

  it("of one's own is told as before", () => {
    expect(defer(false)).toEqual({ notified: [expect.objectContaining({ kind: "routine-deferred", body: "digest: target busy for 30 minutes" })], delivered: [] });
  });
});

describe("a question that expired with nobody responsible", () => {
  function expire(options: { createdBy?: string; active?: boolean; private?: boolean } = {}) {
    const delivered: unknown[] = [];
    tellBotManagers({ isActive: () => options.active ?? true, deliver: (to, delivery) => delivered.push({ to, ...delivery }) }, {
      routine: { name: "digest", createdBy: "createdBy" in options ? options.createdBy : AUTHOR },
      bot: { id: "fox", name: "Fox" } as never, managers: [OWNER], private: options.private ?? false,
    });
    return delivered;
  }

  it("reaches who manages bots when the responsible is gone or unknown", () => {
    for (const options of [{ active: false }, { createdBy: undefined }]) {
      expect(expire(options), JSON.stringify(options)).toEqual([expect.objectContaining({ to: OWNER, kind: "notice", notify: "routine-failed", text: expect.stringContaining("digest") })]);
    }
  });

  it("stays with an active responsible, and keeps the name of a private routine", () => {
    expect(expire()).toEqual([]);
    expect(JSON.stringify(expire({ active: false, private: true }))).not.toContain("digest");
  });
});
