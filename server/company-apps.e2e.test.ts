// A company's connected app reaches a bot only once released to it (ADR 0025), on an isolated server with the fake engine
// and a loopback stand-in for Composio. Nothing reaches a real app.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { startFakeConnectedApps } from "./testing/fake-connected-apps.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("mounts no company app until it is released, refuses it at the relay, and stops at the next call once taken back", async () => {
  const apps = await startFakeConnectedApps();
  apps.connected.slack = true;
  apps.connected.notion = true;
  const gate = join(mkdtempSync(join(tmpdir(), "dmz-company-apps-")), "finish");
  const fixture = await launchVerificationServer({ ...process.env, ...apps.env, FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  try {
    const api = async (method: string, path: string, body?: unknown) =>
      (await fixtureFetch(fixture.info.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fixture.auth!)).json() as Promise<any>;
    const bot = (await api("POST", "/api/bots", { name: "Ops" })).bot;
    await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Look at the channels", sendId: "company-apps-e2e-0001" });
    let bridge: { env: Record<string, string> } | undefined;
    await expect.poll(() => {
      try { bridge = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).mcpConfig?.mcpServers?.composio; } catch { return false; }
      return Boolean(bridge);
    }, { timeout: 20_000 }).toBe(true);
    const env = bridge!.env;
    const allowed = Object.keys(JSON.parse(env.DMZ_CONNECTOR_ALLOWED_TOOLS!));
    expect(allowed).not.toContain("slack");
    expect(allowed).not.toContain("notion");

    let id = 0;
    const call = async (slug: string) => {
      const answer = await (await fetch(env.DMZ_CONNECTOR_UPSTREAM_URL!, {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...JSON.parse(env.DMZ_CONNECTOR_UPSTREAM_HEADERS!) },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: slug, arguments: {} }] } } }),
      })).json() as any;
      return { refused: answer.result?.isError === true, text: String(answer.result?.content?.[0]?.text ?? "") };
    };
    const reached = () => apps.calls.map((one) => one.tool);

    const before = await call("SLACK_LIST_CHANNELS");
    expect(before.refused).toBe(true);
    expect(before.text).toContain("isn't released");
    expect(reached()).toEqual([]);

    const released = async () => (await api("GET", `/api/bots/${bot.id}/resources`)).apps as Array<{ slug: string; released: boolean }>;
    expect(await released()).toEqual(expect.arrayContaining([expect.objectContaining({ slug: "slack", released: false })]));
    expect(await api("PUT", "/api/resource-grants/app/slack", { scope: "bots", bots: [bot.id] })).toMatchObject({ bots: [bot.id] });
    expect(await released()).toEqual(expect.arrayContaining([expect.objectContaining({ slug: "slack", released: true }), expect.objectContaining({ slug: "notion", released: false })]));
    expect((await call("SLACK_LIST_CHANNELS")).refused).toBe(false);
    expect((await call("NOTION_SEARCH_PAGES")).refused, "one release is one app").toBe(true);

    expect(await api("PUT", "/api/resource-grants/app/slack", { scope: "none" })).toMatchObject({ takesEffect: "now" });
    expect((await call("SLACK_LIST_CHANNELS")).refused).toBe(true);
    expect(reached()).toEqual(["SLACK_LIST_CHANNELS"]);
  } finally {
    writeFileSync(gate, "");
    await fixture.close();
    await apps.close();
  }
}, 90_000);
