// Part 7 of the server's HTTP API suite; the fixture (one server per file) is server/testing/index-fixture.ts.
import { request as httpRequest } from "node:http";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { api, asPerson, BASE, delayedJsonBody, drainSharedServer, events, fakeClaudeDump, home, mintTestCapability, ownerAsks, readJsonFileWhenReady, releaseTurn, serverFetch, useIndexServer } from "./testing/index-fixture.ts";
import { proxyHeaders } from "./testing/fixture-fetch.ts";
import type { SseRecorder } from "./testing/sse.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

describe("harness HTTP API", () => {
  useIndexServer();
  afterEach(drainSharedServer);

  it("answers a sign-in finished while its turn still runs once that turn ends, and never after a Stop", async () => {
    let botId: string | undefined;
    try {
      const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        computer: "browser",
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      const busy = () => api("GET", "/api/bots?messages=0").then(({ body }) => body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)?.busy);
      const card = async (id: string) => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages
        .find((message: { id: string }) => message.id === id)?.signIn;
      const turn = async (text: string) => {
        rmSync(fakeClaudeDump, { force: true });
        expect((await api("POST", `/api/bots/${bot.id}/messages`, { text })).status).toBe(202);
        await readJsonFileWhenReady(fakeClaudeDump);
        rmSync(fakeClaudeDump, { force: true });
        const token = await mintTestCapability(BASE, bot.id, bot.threadId);
        const requested = await serverFetch(`/api/internal/request-sign-in`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, site: "example.com" }),
        });
        expect(requested.status).toBe(201);
        return ((await requested.json()) as { messageId: string }).messageId;
      };
      const done = (id: string) => api("POST", `/api/bots/${bot.id}/sign-in-cards/${id}/done`, { threadId: bot.threadId });

      const messageId = await turn("keep working on the dashboard");
      expect(await done(messageId)).toMatchObject({ status: 200, body: { done: true, resumed: false } });
      await new Promise((resolve) => setTimeout(resolve, 750));
      expect(existsSync(fakeClaudeDump)).toBe(false);
      expect(await card(messageId)).toMatchObject({ done: true });
      expect((await card(messageId)).resumed).toBeUndefined();
      await releaseTurn(bot.id);
      const resumed = await readJsonFileWhenReady<{ prompt: unknown }>(fakeClaudeDump, 10_000);
      expect(JSON.stringify(resumed.prompt)).toContain("the person finished signing in to example.com");
      await expect.poll(async () => (await card(messageId)).resumed).toBe(true);
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(busy, { timeout: 10_000 }).toBe(false);

      const stoppedId = await turn("keep working on the dashboard again");
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(busy, { timeout: 10_000 }).toBe(false);
      expect(await done(stoppedId)).toMatchObject({ status: 200, body: { done: true, resumed: false } });
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      expect(existsSync(fakeClaudeDump)).toBe(false);
      expect(await busy()).toBe(false);
      expect(await card(stoppedId)).toMatchObject({ done: true });
      expect((await card(stoppedId)).resumed).toBeUndefined();
    } finally {
      if (botId) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 60_000);

  it("saves a login from the sign-in card for its site, resumes the bot to fill it, and never hands the password back", async () => {
    // Obvious fakes only.
    const password = "fake-card-Passw0rd!";
    const twoFactorKey = "JBSWY3DPEHPK3PXP";
    let botId: string | undefined;
    let loginId: string | undefined;
    const answers: string[] = [];
    try {
      const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        computer: "browser",
        modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      })).status).toBe(200);
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "fetch the invoices" })).status).toBe(202);
      await readJsonFileWhenReady(fakeClaudeDump);
      rmSync(fakeClaudeDump, { force: true });
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const requested = await serverFetch(`/api/internal/request-sign-in`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, site: "https://accounts.example.com/login", reason: "The invoices are behind a login." }),
      });
      expect(requested.status).toBe(201);
      const { messageId } = await requested.json() as { messageId: string };
      await releaseTurn(bot.id);
      const save = async (body: unknown) => {
        const response = await api("POST", `/api/bots/${bot.id}/sign-in-cards/${messageId}/save-login`, body);
        answers.push(JSON.stringify(response.body));
        return response;
      };
      const card = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages
        .find((message: { id: string }) => message.id === messageId);

      expect(await save({ threadId: bot.threadId, username: "alice@example.com", password, totp: "not a key" }))
        .toMatchObject({ status: 400, body: { error: expect.stringContaining("2FA key is not valid") } });
      expect(await save({ threadId: bot.threadId, username: "alice@example.com", password: "" })).toMatchObject({ status: 400 });
      expect((await card()).signIn.done).toBeUndefined();
      expect((await api("GET", "/api/logins")).body.logins).toEqual([]);

      rmSync(fakeClaudeDump, { force: true });
      expect(await save({ threadId: bot.threadId, username: "alice@example.com", password, totp: twoFactorKey }))
        .toMatchObject({ status: 200, body: { done: true, resumed: true, saved: true, site: "example.com" } });
      const resumed = await readJsonFileWhenReady<{ prompt: unknown }>(fakeClaudeDump);
      expect(JSON.stringify(resumed.prompt)).toContain("the person saved a login for example.com. Open its login page in your browser and call fill_login there");
      expect((await card()).signIn).toMatchObject({ done: true, savedLogin: "example.com", resumed: true });
      expect((await save({ threadId: bot.threadId, username: "bob", password: "fake-other-pass" })).status).toBe(409);

      const listed = await api("GET", "/api/logins");
      answers.push(JSON.stringify(listed.body));
      expect(listed.body.logins).toEqual([expect.objectContaining({
        site: "example.com", hosts: ["accounts.example.com"], exactHost: false, username: "alice@example.com", hasTotp: true, source: "card", bots: [bot.id],
      })]);
      loginId = listed.body.logins[0].id;
      expect(listed.body.onePassword).toEqual({ connected: false });

      const transcript = JSON.stringify((await api("GET", `/api/threads/${bot.threadId}/messages`)).body);
      const sealed = readFileSync(join(home, ".dmzbot", "logins.json.enc"));
      for (const secret of [password, twoFactorKey]) {
        for (const answer of answers) expect(answer).not.toContain(secret);
        expect(transcript).not.toContain(secret);
        expect(JSON.stringify(resumed.prompt)).not.toContain(secret);
        expect(sealed.includes(Buffer.from(secret))).toBe(false);
      }
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
    } finally {
      if (loginId) await api("DELETE", `/api/logins/${loginId}`);
      if (botId) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      rmSync(fakeClaudeDump, { force: true });
    }
  }, 60_000);

  it("fill_login answers where it cannot reach with a status that sends the bot to request_sign_in", async () => {
    let botId: string | undefined;
    try {
      const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials", "computer"))).body.bot;
      botId = bot.id;
      const fill = async () => {
        await ownerAsks({ botId: bot.id }, bot.threadId);
        const token = await mintTestCapability(BASE, bot.id, bot.threadId);
        const response = await serverFetch(`/api/internal/fill-login`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId }),
        });
        expect(response.status).toBe(200);
        return await response.json() as { ok: boolean; text: string };
      };
      expect(await fill()).toEqual({ ok: false, text: "fill_login works in the built-in browser, and this conversation has none. Call request_sign_in instead." });
      // This computer is a place no server has: with the browser off here it reads as Off.
      expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: "local" })).status).toBe(200);
      expect((await fill()).text).toBe("fill_login works in the built-in browser, and this conversation has none. Call request_sign_in instead.");
      expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: "cloud" })).status).toBe(200);
      const onScreen = await fill();
      expect(onScreen.ok).toBe(false);
      expect(onScreen.text).toContain("it cannot prove which site a box belongs to, so it never types one there");
      expect(onScreen.text).toContain("Call request_sign_in so the person signs in on");
      expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: "browser" })).status).toBe(200);
      const inBrowser = await fill();
      expect(inBrowser.ok).toBe(false);
      expect(inBrowser.text).toContain("request_sign_in");
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
    }
  });

  it("refuses a sign-in request where nothing names a place to sign in", async () => {
    let botId: string | undefined;
    try {
      const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
      botId = bot.id;
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const response = await serverFetch(`/api/internal/request-sign-in`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, site: "example.com" }),
      });
      expect(response.status).toBe(409);
      expect((await response.json() as { error: string }).error).toMatch(/no browser or computer/);
      const messages = (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages;
      expect(messages.some((message: { kind: string }) => message.kind === "signin")).toBe(false);
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
    }
  });

  it("supersedes an earlier pending credential card when the same key is asked for again", async () => {
    let botId: string | undefined;
    try {
      expect((await api("PUT", "/api/config", { box: { token: "" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
      botId = bot.id;
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      const request = (reason: string) => serverFetch(`/api/internal/request-credential`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          fromBotId: bot.id,
          fromThreadId: bot.threadId,
          credentialId: "openaiImageApiKey",
          reason,
        }),
      });

      const first = await request("needed for the first task");
      expect(first.status).toBe(201);
      const firstCard = (await first.json()) as { messageId: string };
      const second = await request("needed for the second task");
      expect(second.status).toBe(201);
      const secondCard = (await second.json()) as { messageId: string };
      expect(secondCard.messageId).not.toBe(firstCard.messageId);

      const state = (await api("GET", "/api/bots?messages=20")).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id);
      const card = (id: string) => state?.messages
        .find((message: { id: string }) => message.id === id);
      expect(card(firstCard.messageId)?.secret).toMatchObject({ superseded: true });
      expect(card(secondCard.messageId)?.secret?.superseded).toBeUndefined();

      const stale = await api("POST", `/api/bots/${bot.id}/secret-cards/${firstCard.messageId}/dismiss`, {
        threadId: bot.threadId,
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toMatch(/superseded by a newer one/i);
      const fresh = await api("POST", `/api/bots/${bot.id}/secret-cards/${secondCard.messageId}/dismiss`, {
        threadId: bot.threadId,
      });
      expect(fresh).toMatchObject({ status: 200, body: { dismissed: true } });
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      await api("PUT", "/api/config", { box: { token: "" } });
    }
  });

  it("leaves the earlier pending credential card actionable when the fresh card append fails", async () => {
    let botId: string | undefined;
    try {
      expect((await api("PUT", "/api/config", { box: { token: "" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
      botId = bot.id;
      const token = await mintTestCapability(BASE, bot.id, bot.threadId);
      // The held lock stalls the server's event loop for SQLite's 5 s busy timeout, as long as Node's 5 s keep-alive
      // timeout, so the server closes every idle pooled connection as it wakes, racing a request sent on one (ECONNRESET).
      const unpooled = (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
        new Promise<{ status: number; body: any }>((resolve, reject) => {
          const sent = httpRequest(`${BASE}${path}`, { method, agent: false, headers }, (response) => {
            let text = "";
            response.setEncoding("utf8");
            response.on("data", (chunk) => { text += chunk; });
            response.on("end", () => resolve({ status: response.statusCode ?? 0, body: text ? JSON.parse(text) : null }));
          });
          sent.on("error", reject);
          sent.end(body);
        });
      const asOwner = proxyHeaders(asPerson({ email: "owner@acme.test" }));
      const request = (reason: string) => unpooled("POST", "/api/internal/request-credential",
        { authorization: `Bearer ${token}`, "content-type": "application/json" },
        JSON.stringify({ fromBotId: bot.id, fromThreadId: bot.threadId, credentialId: "openaiImageApiKey", reason }));

      const first = await request("needed for the first task");
      expect(first.status).toBe(201);
      const firstCard = first.body as { messageId: string };

      // A second connection holds the database write lock, so the fresh card's append fails mid-request. It waits for
      // a write the harness may still be finishing from the first card instead of failing at once.
      const lockDb = new DatabaseSync(join(home, ".dmzbot", "messages.db"), { timeout: 5_000 });
      lockDb.exec("BEGIN IMMEDIATE");
      try {
        const failed = await request("needed for the second task");
        expect(failed.status).toBeGreaterThanOrEqual(500);
      } finally {
        lockDb.exec("COMMIT");
        lockDb.close();
      }

      const card = async (id: string) => (await unpooled("GET", "/api/bots?messages=20", asOwner)).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)?.messages
        .find((message: { id: string }) => message.id === id);
      expect((await card(firstCard.messageId))?.secret?.superseded).toBeUndefined();

      const third = await request("needed for the third task");
      expect(third.status).toBe(201);
      const thirdCard = third.body as { messageId: string };
      expect((await card(firstCard.messageId))?.secret).toMatchObject({ superseded: true });
      expect((await card(thirdCard.messageId))?.secret?.superseded).toBeUndefined();
    } finally {
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      await api("PUT", "/api/config", { box: { token: "" } });
    }
  });

  it("reports a failed routine once, not twice", async () => {
    // A routine reports through onDispatchError too, so this pins the count, not merely the presence.
    let botId: string | undefined;
    let routineId: string | undefined;
    let stream: SseRecorder | undefined;
    try {
      expect((await api("PUT", "/api/config", { box: { token: "" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "computer", "credentials"))).body.bot;
      botId = bot.id;
      expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: "cloud" })).status).toBe(200);
      const created = await api("POST", "/api/routines", {
        name: "Cloud check",
        prompt: "look at the cloud desktop",
        target: "bot",
        botId: bot.id,
        runOn: "computer",
        enabled: true,
        schedule: { type: "daily", time: "10:00", weekdays: [1, 2, 3, 4, 5] },
      });
      expect(created.status).toBe(201);
      routineId = created.body.routine.id;
      stream = await events();
      await stream.until((frame) => frame.kind === "hello");
      expect((await api("POST", `/api/routines/${created.body.routine.id}/run`)).status).toBe(201);
      await stream.until(
        (frame) =>
          frame.kind === "notify" &&
          frame.notification?.kind === "routine-failed" &&
          frame.notification?.botId === bot.id,
        5_000,
      );
      const buzzes = stream.frames.filter(
        (frame: { kind?: string; notification?: { kind?: string; botId?: string } }) =>
          frame.kind === "notify" && frame.notification?.botId === bot.id,
      );
      expect(buzzes.map((frame: { notification: { kind: string } }) => frame.notification.kind)).toEqual([
        "routine-failed",
      ]);
    } finally {
      stream?.close();
      if (routineId) await api("DELETE", `/api/routines/${routineId}`);
      if (botId) await api("DELETE", `/api/bots/${botId}`);
      await api("PUT", "/api/config", { box: { token: "" } });
    }
  });

  it("creates a fully configured bot in one request and greets with its final name", async () => {
    const created = await api("POST", "/api/bots", withOnly({
      name: "  Pathfinder  ",
      title: "Researcher",
      description: "Maps the problem before acting.",
      modelSelection: { instanceId: "  ghost  ", model: "  ghost-1  ", effort: "high" },
    }, "browser", "credentials"));
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    try {
      expect(bot).toMatchObject({
        name: "Pathfinder",
        title: "Researcher",
        description: "Maps the problem before acting.",
        modelSelection: { instanceId: "ghost", model: "ghost-1", effort: "high" },
      });
      expect(bot.messages[0].text).toContain("Pathfinder");
      expect(bot.messages[0].text).not.toContain("Maus");
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("opts MCP-style model writes into the current live catalog without narrowing general writes", async () => {
    const instances = (await api("GET", "/api/instances")).body.instances;
    const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
    expect(claude.snapshot.state).toBe("available");
    const customModel = `${claude.models.default}-custom`;
    const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
    try {
      const general = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: customModel },
      });
      expect(general.status).toBe(200);
      expect(general.body.bot.modelSelection.model).toBe(customModel);

      const strictPatch = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: customModel },
        requireAvailableModel: true,
      });
      expect(strictPatch.status).toBe(400);
      expect(strictPatch.body.error).toMatch(/not offered/i);

      const beforeIds = (await api("GET", "/api/bots?messages=0")).body.bots.map(
        (candidate: { id: string }) => candidate.id,
      );
      const strictCreate = await api("POST", "/api/bots", withOnly({
        name: "Should not exist",
        modelSelection: { instanceId: "claude", model: customModel },
        requireAvailableModel: true,
      }, "browser", "credentials"));
      expect(strictCreate.status).toBe(400);
      const afterIds = (await api("GET", "/api/bots?messages=0")).body.bots.map(
        (candidate: { id: string }) => candidate.id,
      );
      expect(afterIds).toEqual(beforeIds);

      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        requireAvailableModel: "yes",
      })).status).toBe(400);
      expect((await api("POST", "/api/bots", withOnly({
        name: "Missing selection",
        requireAvailableModel: true,
      }, "browser", "credentials"))).status).toBe(400);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("rejects incomplete model selections instead of persisting a broken bot", async () => {
    const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
    try {
      const missingModel = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "ghost" },
      });
      expect(missingModel.status).toBe(400);
      expect(missingModel.body.error).toContain("modelSelection.model");

      const missingInstance = await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { model: "ghost-1" },
      });
      expect(missingInstance.status).toBe(400);
      expect(missingInstance.body.error).toContain("modelSelection.instanceId");

      const reread = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(reread.modelSelection).toEqual(bot.modelSelection);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("switches a bot's selected task without stopping its running task", async () => {
    const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
    let runningTask = bot.threadId;
    try {
      const instances = (await api("GET", "/api/instances")).body.instances;
      const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
      expect(claude.snapshot.state).toBe("available");
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: claude.models.default },
      })).status).toBe(200);

      const originalTask = bot.threadId;
      const created = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Running task" });
      expect(created.status).toBe(201);
      runningTask = created.body.task.threadId;
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "keep running", threadId: runningTask })).status).toBe(202);

      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body.bots.find(
          (candidate: { id: string }) => candidate.id === bot.id,
        );
        return state?.busy;
      }).toBe(true);

      const switched = await api("POST", `/api/bots/${bot.id}/tasks/${originalTask}`);
      expect(switched.status).toBe(200);
      const current = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(current.threadId).toBe(originalTask);
      expect(current.tasks.find((task: { threadId: string }) => task.threadId === runningTask)?.busy).toBe(true);
      expect(current.tasks.find((task: { threadId: string }) => task.threadId === originalTask)?.busy).toBe(false);
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: runningTask })).status).toBe(200);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      )?.tasks.find((task: { threadId: string }) => task.threadId === runningTask)?.busy).toBe(false);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: runningTask });
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it.each(["tasks", "active-branch"])("rechecks bot state after a delayed body for %s", async (operation) => {
    const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
    const claude = (await api("GET", "/api/instances")).body.instances.find(
      (instance: { instanceId: string }) => instance.instanceId === "claude",
    );
    expect((await api("PATCH", `/api/bots/${bot.id}`, {
      modelSelection: { instanceId: "claude", model: claude.models.default },
    })).status).toBe(200);
    const before = (await api("GET", "/api/bots")).body.bots.find(
      (candidate: { id: string }) => candidate.id === bot.id,
    );
    const held = await delayedJsonBody("POST", `/api/bots/${bot.id}/${operation}`,
      operation === "tasks" ? { title: "Delayed task" } : { messageId: before.messages[0].id });
    try {
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "keep running" })).status).toBe(202);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      )?.busy).toBe(true);
      const completed = await held.finish();
      const current = (await api("GET", "/api/bots")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      if (operation === "tasks") {
        expect(completed.status).toBe(201);
        expect(current.threadId).toBe(completed.body.task.threadId);
        expect(current.tasks).toHaveLength(before.tasks.length + 1);
        expect(completed.body.bot.modelSelection).toEqual(before.modelSelection);
        expect(completed.body.task.modelSelection).toEqual(before.modelSelection);
        expect(completed.body.task.busy).toBe(false);
      } else {
        expect(completed.status).toBe(409);
        expect(completed.body.error).toMatch(/working/i);
        expect(current.threadId).toBe(before.threadId);
        expect(current.tasks).toHaveLength(before.tasks.length);
      }
      expect(current.tasks.find((task: { threadId: string }) => task.threadId === before.threadId)?.busy).toBe(true);
      const running = (await api("GET", `/api/threads/${before.threadId}/messages`)).body;
      expect(running.activeLeafId).not.toBe(before.messages[0].id);
      expect(running.messages.some((message: { text?: string }) => message.text === "keep running")).toBe(true);
    } finally {
      held.close();
      await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: before.threadId });
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it.each(["POST", "PATCH"])("rechecks channel state after a delayed body for %s tasks", async (method) => {
    const bot = (await api("POST", "/api/bots", withOnly({}, "browser", "credentials"))).body.bot;
    const claude = (await api("GET", "/api/instances")).body.instances.find(
      (instance: { instanceId: string }) => instance.instanceId === "claude",
    );
    expect((await api("PATCH", `/api/bots/${bot.id}`, {
      modelSelection: { instanceId: "claude", model: claude.models.default },
    })).status).toBe(200);
    const room = (await api("POST", "/api/groups", {
      name: "Delayed task changes",
      memberIds: [bot.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } },
    })).body.group;
    const held = await delayedJsonBody(method,
      `/api/groups/${room.id}/tasks${method === "PATCH" ? `/${room.threadId}` : ""}`,
      { title: "Delayed task" });
    try {
      expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "keep running" })).status).toBe(202);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.groups.find(
        (candidate: { id: string }) => candidate.id === room.id,
      )?.working).toBe(true);
      const finished = await held.finish();
      const current = (await api("GET", "/api/bots?messages=0")).body.groups.find(
        (candidate: { id: string }) => candidate.id === room.id,
      );
      const running = current.tasks.find((task: { threadId: string }) => task.threadId === room.threadId);
      expect(running.working).toBe(true);
      if (method === "POST") {
        expect(finished.status).toBe(201);
        expect(current.tasks).toHaveLength(2);
      } else {
        // A person may rename a thread while its turn runs; the turn's own titles leave that name alone.
        expect(finished.status).toBe(200);
        expect(current.tasks).toHaveLength(1);
        expect(running).toMatchObject({ title: "Delayed task", titleMode: "manual" });
      }
    } finally {
      held.close();
      await api("POST", `/api/groups/${room.id}/interrupt`, {});
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.groups.find(
        (candidate: { id: string }) => candidate.id === room.id,
      )?.working, { timeout: 5_000 }).toBe(false);
      await api("DELETE", `/api/groups/${room.id}`);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });
});
