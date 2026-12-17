// Who else is told that a routine failed (2026-12-17-07): its author, once, and only what they may read.
import { describe, expect, it } from "vitest";

import { tellRoutineAuthor } from "./routine-author-notice.ts";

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
