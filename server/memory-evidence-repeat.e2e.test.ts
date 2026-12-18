import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import type { WireBot } from "../shared/wire.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { ORGANIZE_MARKER } from "./memory-organize.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("captures a repeated quote only when a real statement supports it", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dmz-memory-evidence-"));
  const routes = join(scratch, "routes.json");
  writeFileSync(routes, JSON.stringify({
    [CAPTURE_MARKER]: JSON.stringify([{
      text: "The person prefers short replies", kind: "preference",
      evidence: "I prefer short replies", aboutUser: true,
    }]),
    [ORGANIZE_MARKER]: '{"moves": []}',
  }));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CODEX_TEXT_ROUTES: routes }, undefined, undefined, undefined, undefined, ["codex"], undefined, undefined, undefined, { serverMode: true });
  const api = async <T>(path: string, method = "GET", body?: unknown, status = 200): Promise<T> => {
    const response = await fixtureFetch(fixture.info.url + path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    expect(response.status, `${method} ${path}`).toBe(status);
    return response.json() as Promise<T>;
  };
  try {
    const { instances } = await api<{ instances: Array<{ instanceId: string; models: { default: string } }> }>("/api/instances");
    const codex = instances.find((instance) => instance.instanceId === "codex")!;
    await api("/api/config", "PUT", { memory: { captureQuietMs: 1_000 } });
    for (const [person, added] of [
      ["Did I say I prefer short replies? Have I said I prefer short replies?", 0],
      ["Did I say I prefer short replies? I prefer short replies.", 1],
    ] as const) {
      const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", {
        name: `Evidence ${added}`, modelSelection: { instanceId: "codex", model: codex.models.default },
      }, 201);
      const control = (...args: string[]) => runControlDmz(args, { env: fixture.auth!.env });
      await control("send", "--bot", bot.id, "--task", bot.threadId, "--text", person);
      expect(await control("wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30")).toMatchObject({ status: "settled" });
      // A person's own conversation is captured into that person's layer of the bot, never into its shared memory.
      const { botId: layer } = await api<{ botId: string }>(`/api/bots/${bot.id}/memory/mine`);
      expect(layer).not.toBe(bot.id);
      // No route reads a layer's upkeep status or journal (finding B3b): both come from the data folder.
      const disk = (path: string) => { try { return readFileSync(join(fixture.info.dataDir, path), "utf8"); } catch { return ""; } };
      const lastCapture = () => (JSON.parse(disk("memory-upkeep.json") || "{}") as { bots?: Record<string, { lastCapture?: { added: number } }> }).bots?.[layer]?.lastCapture;
      await expect.poll(lastCapture, { timeout: 20_000 }).toBeDefined();
      expect(lastCapture()?.added).toBe(added);
      const { text } = await api<{ text: string }>(`/api/bots/${bot.id}/memory/mine/file?path=MEMORY.md`);
      expect(text.includes("The person prefers short replies")).toBe(added === 1);
      expect((await api<{ text: string }>(`/api/bots/${bot.id}/memory/file?path=MEMORY.md`)).text).not.toContain("The person prefers short replies");
      const captures = () => disk(`memory-journal/${layer}.ndjson`).split("\n").filter(Boolean).map((line) => JSON.parse(line) as { via: string }).filter((row) => row.via === "capture");
      await expect.poll(() => captures().length, { timeout: 10_000 }).toBe(added);
      // What was learned about the person goes into their own About you, the text the settings screen reads.
      const { aboutMe } = await api<{ aboutMe?: string }>("/api/me");
      expect((aboutMe ?? "").includes("The person prefers short replies")).toBe(added === 1);
    }
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 120_000);
