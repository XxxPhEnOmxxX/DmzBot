// The voice note a stranger leaves is heard and gone (spec 2026-12-27-97, section 7).
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { MediaSink } from "./driver.ts";
import { createLeftVoice } from "./left-voice.ts";

/** An Ogg/Opus file of this many seconds: the head page and one that ends there. */
function note(seconds: number): Buffer {
  const page = (position: bigint, body: Buffer) => {
    const head = Buffer.alloc(28);
    head.write("OggS");
    head.writeBigInt64LE(position, 6);
    head[26] = 1;
    head[27] = body.length;
    return Buffer.concat([head, body]);
  };
  const opus = Buffer.alloc(19);
  opus.write("OpusHead");
  return Buffer.concat([page(0n, opus), page(BigInt(seconds * 48_000), Buffer.from("x"))]);
}

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-left-voice-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const files = () => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : []);
const MEDIA = { ref: "f1", kind: "voice" as const, mime: "audio/ogg" };
function voice({ bytes = note(10), max = 1_000_000, said = "is it for sale" as string | null, fetch = async (sink: MediaSink) => { await sink.write(bytes); } } = {}) {
  const heard: Buffer[] = [];
  const hear = createLeftVoice({
    dir, max: () => max, media: () => (_ref, sink) => fetch(sink),
    hear: async (file) => { heard.push(readFileSync(file.path)); if (said === null) throw new Error("the service is down"); return said ? { text: said } : { unheard: "silent" as const }; },
  });
  return { heard, run: () => hear("mine", MEDIA) };
}

describe("a voice note that a stranger left", () => {
  it("is heard as written words, and nothing of it stays on disk", async () => {
    const box = voice();
    expect(await box.run()).toBe("is it for sale");
    expect(box.heard).toHaveLength(1);
    expect(files()).toEqual([]);
  });

  it.each([["is not heard", ""], ["fails to be transcribed", null]])("says nothing and leaves nothing when it %s", async (_, said) => {
    expect(await voice({ said }).run()).toBeNull();
    expect(files()).toEqual([]);
  });

  it("leaves nothing when the download fails, or is larger than the connection takes", async () => {
    for (const box of [voice({ fetch: async () => { throw new Error("gone"); } }), voice({ max: 10 }), voice({ max: 0 })]) {
      expect(await box.run()).toBeNull();
      expect(box.heard).toEqual([]);
      expect(files()).toEqual([]);
    }
  });

  it("is not heard past two minutes", async () => {
    const box = voice({ bytes: note(121) });
    expect(await box.run()).toEqual({ tooLong: true });
    expect(box.heard).toEqual([]);
    expect(await voice({ bytes: note(120) }).run()).toBe("is it for sale");
  });
});

// A stop in the middle leaves files behind: all of them are where the next start deletes.
describe("what is written on disk while it is heard", () => {
  it("is in the folder that goes at the next start, the converted audio too", async () => {
    const bin = `${dir}-bin`, seen = join(bin, "args");
    mkdirSync(bin);
    writeFileSync(join(bin, "ffmpeg"), `#!/bin/sh\necho "$@" > ${seen}\nexit 1\n`);
    chmodSync(join(bin, "ffmpeg"), 0o755);
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
      // Not Ogg: its length is not told by the file, so it is converted.
      await voice({ bytes: Buffer.from("an mp3, say") }).run();
      const out = readFileSync(seen, "utf8").trim().split(" ").at(-1)!;
      expect(out.startsWith(`${dir}/`), out).toBe(true);
    } finally {
      process.env.PATH = path;
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it("is where the transcriber is told to write what it converts", async () => {
    const told: string[] = [];
    await createLeftVoice({ dir, max: () => 1_000_000, media: () => (_ref, sink) => sink.write(note(10)), hear: async (_file, tmp) => { told.push(tmp); return { text: "x" }; } })("mine", MEDIA);
    expect(told[0]?.startsWith(`${dir}/`)).toBe(true);
  });
});
