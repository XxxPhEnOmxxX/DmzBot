// Against the real server: the direct and room prompts are assembled in two places, and only the assembled bytes prove
// that a tool selection reaches both.
import { readFileSync, rmSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const DENIED = ["trigger", "trigger_info", "delete_trigger", "memory_update"];

it("keeps the text of denied tools out of the direct and room prompts", async () => {
  const fixture = await launchVerificationServer(process.env);
  const env = fixture.auth!.env;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    // SAFETY: every route used here answers a JSON object
    const result = await response.json() as { [key: string]: unknown };
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result;
  };
  const dumped = () => {
    try {
      // SAFETY: the fake CLI writes exactly this shape; a missing or partial file reads as no dump yet
      return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { systemPrompt?: string; prompt?: unknown };
    } catch {
      return undefined;
    }
  };
  try {
    // SAFETY: control-dmz returns the created bot record under `bot`
    const { bot: lead } = await runControlDmz(["new-bot", "--connect", "automations,credentials", "--name", "Lead"], { env }) as { bot: { id: string } };
    // SAFETY: same shape as above
    const { bot: helper } = await runControlDmz(["new-bot", "--connect", "automations,credentials", "--name", "Helper"], { env }) as { bot: { id: string } };
    // SAFETY: the groups route returns the created room under `group`
    const { group } = await api("POST", "/api/groups", {
      name: "Garden room", memberIds: [lead.id, helper.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } },
    }) as { group: { id: string } };
    const prompts = async () => {
      rmSync(fixture.fixtureDumpPath, { force: true });
      await runControlDmz(["send", "--bot", lead.id, "--text", "bom dia"], { env });
      await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
      const direct = dumped()?.systemPrompt ?? "";
      await api("POST", `/api/groups/${group.id}/messages`, { text: "Lead, bom dia" });
      await expect.poll(() => JSON.stringify(dumped() ?? "").includes("Reply to the conversation above as"), { timeout: 30_000 }).toBe(true);
      await runControlDmz(["wait", "--bot", lead.id, "--timeout", "30"], { env });
      return { direct, room: dumped()?.systemPrompt ?? "" };
    };
    const without = async (scope: unknown) => {
      await api("PATCH", `/api/bots/${lead.id}`, { toolScope: scope });
      return prompts();
    };

    const before = await prompts();
    for (const prompt of [before.direct, before.room]) expect(prompt).toContain("trigger action=create");

    for (const scope of [
      { deny: DENIED.map((name) => `mcp:agents:${name}`) },
      { allow: ["native:*", "mcp:agents:list_bots", "mcp:agents:request_credential"] },
    ]) {
      const after = await without(scope);
      for (const prompt of [after.direct, after.room]) {
        expect(prompt).toContain("request_credential");
        expect(prompt).not.toContain("trigger action=");
        for (const name of DENIED.filter((one) => one.includes("_"))) expect(prompt).not.toContain(name);
      }
      expect(Buffer.byteLength(after.direct)).toBeLessThan(Buffer.byteLength(before.direct) - 2_000);
      expect(Buffer.byteLength(after.room)).toBeLessThan(Buffer.byteLength(before.room) - 2_000);
    }
  } finally {
    await fixture.close();
  }
}, 180_000);
