import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";

import { wavBytes } from "../testing/audio-fixtures.ts";
import { oggOpusSeconds } from "../tts/ogg-opus.ts";

// attachments.ts reads the data folder as it loads.
const home = mkdtempSync(join(tmpdir(), "dmz-messenger-files-"));
vi.stubEnv("DMZ_DATA_DIR", home);
const { keepIncoming, voiceNoteOf } = await import("./messenger-files.ts");
afterAll(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

function hasFfmpeg(): boolean {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
}
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const keep = (bytes: Buffer, mime: string, n: number) => keepIncoming((async function* () { yield bytes; })(), "a.jpg", mime, id(n));

it("keeps a picture as what its bytes are, and one that is none as a file no engine is shown", async () => {
  expect(await keep(PNG, "image/jpeg", 1)).toMatchObject({ mime: "image/png", path: expect.stringMatching(/\.png$/) });
  const fake = await keep(Buffer.from("<svg onload=x>"), "image/png", 2);
  expect(fake).toMatchObject({ mime: "application/octet-stream", path: expect.stringMatching(/\.bin$/), name: "a.jpg" });
  expect(readFileSync(fake.path, "utf8")).toBe("<svg onload=x>");
});

it("is one file however many times the same one comes", async () => {
  const first = await keep(PNG, "image/png", 3);
  expect((await keep(PNG, "image/png", 3)).path).toBe(first.path);
});

it("makes no voice note of a file that is not kept here", async () => {
  expect(await voiceNoteOf({ ref: "../config.json", kind: "audio", name: "a", mime: "audio/mpeg", bytes: 1 }, 100, new AbortController().signal)).toBeNull();
});

it.skipIf(!hasFfmpeg())("makes one, with the real converter, of a recording kept here", async () => {
  const { path } = await keepIncoming((async function* () { yield wavBytes(1); })(), "note.wav", "audio/wav", id(4)), file = { ref: basename(path), kind: "audio" as const, name: "note.wav", mime: "audio/wav", bytes: 1 };
  const note = await voiceNoteOf(file, 1024 * 1024, new AbortController().signal);
  expect(oggOpusSeconds(note!.bytes)).toBeCloseTo(1, 0);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(await voiceNoteOf(file, 10, new AbortController().signal)).toBeNull();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("too-long"));
});
