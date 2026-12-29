import { describe, expect, it } from "vitest";

import { permissionGaps, undeclared, unfit } from "./abilities.ts";
import type { MediaKind, OutMedia, Outgoing } from "./driver.ts";
import { PROFILES } from "./testing/profiles.ts";

const can = PROFILES.free;
const without = (path: string): unknown => {
  const copy = structuredClone(can) as unknown as Record<string, unknown>, keys = path.split("."), last = keys.pop()!;
  delete keys.reduce((at, key) => at[key] as Record<string, unknown>, copy)[last];
  return copy;
};

describe("what a connection declares", () => {
  it("is whole in each profile of the tests", () => {
    for (const [name, profile] of Object.entries(PROFILES)) expect(undeclared(profile), name).toBeNull();
  });

  it.each(["starts", "replyWindowMs", "groups", "groupReads", "choices", "text", "text.max", "text.style", "media", "media.in", "media.in.voice", "media.out.image", "signals.read", "signals.typing", "extras", "needsPublicAddress", "sameIdOnRetry", "opensBy"])("names %s when it is missing", (path) => {
    expect(undeclared(without(path))).toBe(path);
  });

  it("names a value that means nothing", () => {
    expect(undeclared({ ...can, starts: "sometimes" })).toBe("starts");
    expect(undeclared({ ...can, replyWindowMs: 0 })).toBe("replyWindowMs");
    expect(undeclared({ ...can, choices: -1 })).toBe("choices");
    expect(undeclared({ ...can, text: { ...can.text, max: 0 } })).toBe("text.max");
    expect(undeclared({ ...can, media: { ...can.media, in: { ...can.media.in, audio: Number.NaN } } })).toBe("media.in.audio");
    expect(undeclared({ ...can, extras: ["polls", "telepathy"] })).toBe("extras");
    expect(undeclared({ ...can, service: "Some Service" })).toBe("service");
    expect(undeclared({ ...can, choiceChars: 0 })).toBe("choiceChars");
    expect(undeclared({ ...can, service: "some-service", choiceChars: 72 })).toBeNull();
    expect(undeclared(null)).toBe("starts");
  });
});

describe("the permissions a connection cannot meet", () => {
  it("are none when it can do everything", () => expect(permissionGaps(PROFILES.free)).toEqual({}));

  it("are the groups, where the service has none", () => {
    expect(permissionGaps({ ...can, groups: "none" })).toEqual({ groups: "no-groups", "manage-group": "no-groups" });
  });

  it("are the files, only where none goes either way", () => {
    const none = { image: 0, document: 0, audio: 0, voice: 0 };
    expect(permissionGaps({ ...can, media: { in: none, out: none } })).toEqual({ media: "no-media" });
    expect(permissionGaps({ ...can, media: { in: { ...none, voice: 1 }, out: none } })).toEqual({});
  });

  it("are writing first, only where the service never starts and closes the answer too: who wrote once is still reached", () => {
    expect(permissionGaps(PROFILES.replies)).toEqual({});
    expect(permissionGaps({ ...PROFILES.replies, replyWindowMs: 1_000 })).toEqual({ "write-contact": "cannot-start", "start-user": "cannot-start" });
    expect(permissionGaps(PROFILES.templates)).toEqual({ groups: "no-groups", "manage-group": "no-groups" });
  });
});

describe("what does not fit in a connection", () => {
  const out = (more: Partial<Outgoing>): Outgoing => ({ conversation: "c", id: "1", reply: true, ...more });
  const file = (kind: MediaKind, bytes: number): OutMedia => ({ kind, name: "a", mime: "x/y", bytes, async *read() {} });

  it("is said before anything leaves", () => {
    const small = { ...can, choices: 2, text: { ...can.text, max: 4 }, media: { ...can.media, out: { image: 10, document: 10, audio: 0, voice: 0 } } };
    expect(unfit(out({ text: "four", choices: ["a", "b"], media: file("image", 10) }), small)).toBeNull();
    expect(unfit(out({ text: "fives" }), small)).toBe("too-large");
    expect(unfit(out({ choices: ["a", "b", "c"] }), small)).toBe("unsupported");
    expect(unfit(out({ media: file("image", 11) }), small)).toBe("too-large");
    expect(unfit(out({ media: file("voice", 1) }), small)).toBe("unsupported");
    expect(unfit(out({ choices: ["1234", "12345"] }), { ...small, choiceChars: 4 })).toBe("unsupported");
    expect(unfit(out({ choices: ["1234"] }), { ...small, choiceChars: 4 })).toBeNull();
    const template = { name: "visit", language: "en", values: {} };
    expect(unfit(out({ template }), small)).toBe("unsupported");
    expect(unfit(out({ template }), { ...small, starts: "template" })).toBeNull();
    const alone = { ...small, soundAlone: true as const, media: { in: small.media.in, out: { image: 10, document: 10, audio: 10, voice: 10 } } };
    expect((["audio", "voice", "image"] as const).map((kind) => unfit(out({ text: "hi", media: file(kind, 1) }), alone))).toEqual(["unsupported", "unsupported", null]);
    expect(unfit(out({ media: file("voice", 1) }), alone)).toBeNull();
  });
});
