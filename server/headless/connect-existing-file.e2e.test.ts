import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../../scripts/control-dmz.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { runHeadless } from "./main.ts";
import type { HeadlessIo } from "./output.ts";

let fixture: VerificationServer;
const dir = mkdtempSync(join(tmpdir(), "dmz-connect-existing-"));

beforeAll(async () => { fixture = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: false }); }, 120_000);
afterAll(async () => {
  await fixture?.close();
  await removeTempDir(dir);
});

async function api(path: string, body?: unknown) {
  const response = await fetch(fixture.info.url + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-dmzbot-cli": "1", origin: fixture.info.url },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(response.ok).toBe(true);
  return response.json() as Promise<Record<string, any>>;
}

const capture = () => {
  const out: string[] = [];
  const err: string[] = [];
  const io: HeadlessIo = { out: (text) => out.push(text), err: (text) => err.push(text), readStdin: async () => "" };
  return { io, out, err };
};

it("does not mint a session automatically when the output file already exists", async () => {
  const file = join(dir, "automatic-token");
  writeFileSync(file, "keep this token\n");
  const before = (await api("/api/auth/sessions")).sessions.length;
  const refused = capture();
  expect(await runHeadless(["connect", fixture.info.url, "--out", file], { io: refused.io, env: {} })).toBe(2);
  expect(refused.err[0]).toContain("already exists");
  expect(readFileSync(file, "utf8")).toBe("keep this token\n");
  expect((await api("/api/auth/sessions")).sessions).toHaveLength(before);
}, 120_000);
