import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../scripts/control-dmz.ts";
import { personKeyOf } from "./person-key.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";

describe("usage ledger through real turns", () => {
  let session: VerificationServer;

  beforeEach(async () => {
    session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  }, 60_000);

  afterEach(async () => {
    console.info(JSON.stringify(session.info));
    await session.close();
  });

  const control = (args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
  // As the owner, unless `as` names another seeded person.
  const api = (path: string, init: RequestInit = {}, as?: { cookie: string }) => fixtureFetch(`${session.info.url}${path}`, init, as ?? session.auth!);
  const jsonRequest = (body: unknown): RequestInit => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const seed = (name: string, profile: "admin" | "member") => seedFixturePerson(session.info.dataDir, session.info.url, { profile, name, email: `${profile}@acme.test` });

  it("writes one row per settled turn naming who asked, and reports it by person, bot and model", async () => {
    const created = await control(["new-bot", "--name", "Ledger probe"]);
    const botId = created.bot.id as string;

    await control(["send", "--bot", botId, "--text", "hello from the owner"]);
    expect(JSON.stringify(await control(["wait", "--bot", botId, "--timeout", "30"]))).toContain("settled");

    const ada = seed("Ada", "admin");
    const shared = await api(`/api/bots/${botId}`, { ...jsonRequest({ visibility: { people: [personKeyOf(ada.person.id)] } }), method: "PATCH" });
    expect(shared.status).toBe(200);
    // Ada writes in a conversation of her own: the owner's is private to the owner.
    const opened = await api(`/api/bots/${encodeURIComponent(botId)}/tasks`, jsonRequest({ title: "Ada's" }), ada);
    expect(opened.status).toBe(201);
    const adaThread = ((await opened.json()) as { task: { threadId: string } }).task.threadId;
    const sent = await api(`/api/bots/${encodeURIComponent(botId)}/messages`, jsonRequest({ text: "hello from Ada", threadId: adaThread }), ada);
    expect([200, 201, 202]).toContain(sent.status);
    await expect.poll(async () => ((await (await api(`/api/threads/${adaThread}/messages?limit=20`, {}, ada)).json()) as { messages: Array<{ role: string }> }).messages.some((message) => message.role === "bot"), { timeout: 30_000 }).toBe(true);

    const file = join(session.info.dataDir, "usage", `${new Date().toISOString().slice(0, 7)}.jsonl`);
    await expect.poll(() => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").length : 0), { timeout: 10_000 }).toBe(2);
    const rows = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(rows[0]).toMatchObject({
      botId, botName: "Ledger probe", instanceId: "claude", driverKind: "claudeAgent", costUsd: 0.01, // Server mode has no implicit "owner": the owner is a person like Ada.
      trigger: { kind: "user", label: "owner@acme.test" },
    });
    expect(rows[0].input).toBeGreaterThanOrEqual(10);
    expect(rows[0].output).toBeGreaterThanOrEqual(1);
    expect(rows[0].model).toBeTypeOf("string");
    expect(rows[1]).toMatchObject({ botId, costUsd: 0.01, trigger: { kind: "user", label: "Ada" } });
    expect(readFileSync(file, "utf8")).not.toContain("hello from");

    const byUser = (await (await api("/api/usage?groupBy=user")).json()) as any;
    expect(byUser.groups.map((g: any) => [g.key, g.turns, g.costUsd])).toEqual(
      expect.arrayContaining([["user:owner@acme.test", 1, 0.01], ["user:admin@acme.test", 1, 0.01]]),
    );
    expect(byUser.total).toMatchObject({ turns: 2, unpriced: 0 });
    expect(byUser.total.costUsd).toBeCloseTo(0.02, 6);
    const byBot = (await (await api("/api/usage?groupBy=bot")).json()) as any;
    expect(byBot.groups).toEqual([expect.objectContaining({ key: `bot:${botId}`, label: "Ledger probe", turns: 2 })]);

    const csv = await api("/api/usage.csv");
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect((await csv.text()).trim().split("\n")).toHaveLength(3);

    const client = seed("Client", "member");
    expect((await api("/api/usage", {}, client)).status).toBe(403);
    expect((await api("/api/usage.csv", {}, client)).status).toBe(403);
  }, 120_000);
});
