import { afterEach, describe, expect, it, vi } from "vitest";
import { api, persistBotUpdate, type Bot } from "@/state/store";
import { BotCreationDraft, EMPTY_BOT_DEFAULTS } from "./bot-creation-draft";
import { createConfiguredBot, savedBotDefaults } from "./create-configured-bot";
import { resetIpeConnection } from "@/state/ipe-capability";

afterEach(() => { resetIpeConnection(); vi.unstubAllGlobals(); });
const health = (ipeAvatars?: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ capabilities: { ipeAvatars } }))));

describe("configured bot creation", () => {
  function fixture(mode: "ask" | "auto" | "full" | "custom", fail = 0, selection?: Bot["modelSelection"]) {
    const draft = new BotCreationDraft(EMPTY_BOT_DEFAULTS, vi.fn());
    draft.patch({ name: "Fixture", approvalMode: mode, notifications: false });
    let bot = { ...draft.bot, id: "created", threadId: "initial", approvalMode: "ask" } as Bot;
    if (selection) bot.modelSelection = selection;
    const events: string[] = [];
    const bodies: unknown[] = [];
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      events.push(`${init?.method} ${path}`);
      if (init?.method === "PATCH" && events.filter((event) => event.startsWith("PATCH")).length === fail) throw new Error("Grant rejected");
      const body = JSON.parse(String(init?.body ?? "{}"));
      bodies.push(body);
      if (init?.method === "PATCH") bot = { ...bot, ...body };
      if (path === "/api/bots") bot = { ...bot, ...body.settings };
      return { bot };
    }) as unknown as typeof api;
    return { draft, events, bodies, request };
  }

  it.each([
    { mode: "server member", permissions: ["bots.create"], allowed: false },
    { mode: "server bot manager", permissions: ["bots.manage"], allowed: true },
    { mode: "local", permissions: null, allowed: true },
  ])("sends draft creation settings for $mode only as allowed", async ({ permissions, allowed }) => {
    vi.stubGlobal("fetch", vi.fn(async () => permissions
      ? Response.json({ person: { id: "p1", email: "ada@example.test", name: "Ada", profile: { id: "p", kind: "custom", name: "P" } }, permissions })
      : new Response(null, { status: 404 })));
    const { forgetIdentity, reloadIdentity } = await import("@/identity/use-identity");
    forgetIdentity();
    try {
      await reloadIdentity();
      const f = fixture("ask");
      f.draft.choosePreset({ id: "starter", notes: [], skills: [] });
      const toolScope = { deny: ["mcp:mail:send"] };
      f.draft.patch({ toolScope, modelSelection: { instanceId: "claude", model: "sonnet" } });
      await createConfiguredBot(f.draft, f.request, persistBotUpdate);
      expect(f.events[0]).toBe("POST /api/bots");
      expect(f.bodies[0]).toMatchObject({ modelSelection: { instanceId: "claude", model: "sonnet" }, requireAvailableModel: true });
      if (allowed) {
        expect(f.bodies[0]).toMatchObject({ preset: "starter", settings: { toolScope } });
      } else {
        expect(f.bodies[0]).not.toHaveProperty("preset");
        expect(f.bodies[0]).not.toHaveProperty("settings.toolScope");
      }
    } finally {
      forgetIdentity();
    }
  });

  it("creates the bot wearing the chosen avatar, and sends none to a server without the collection", async () => {
    const avatarId = "estacao-ipe.lupi.mare";
    health(1);
    const f = fixture("ask");
    f.draft.patch({ avatarId, avatarCrop: "mascot" });
    await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).toMatchObject({ settings: { avatarId } });
    resetIpeConnection();
    health();
    const older = fixture("ask");
    older.draft.patch({ avatarId, avatarCrop: "mascot" });
    await createConfiguredBot(older.draft, older.request, persistBotUpdate);
    expect(JSON.stringify(older.bodies)).not.toContain("avatarId");
  });

  it("clears the default avatar when the person goes back to automatic", async () => {
    health(1);
    const f = fixture("ask");
    expect((await savedBotDefaults(f.draft)).profile).toHaveProperty("avatarId", null);
    f.draft.patch({ avatarId: "estacao-ipe.lupi.mare" });
    expect((await savedBotDefaults(f.draft)).profile).toHaveProperty("avatarId", "estacao-ipe.lupi.mare");
    resetIpeConnection();
    health();
    expect((await savedBotDefaults(f.draft)).profile).not.toHaveProperty("avatarId");
  });

  it("names the model the bot is made from: the ready bot chosen, New bot when none was, and none for a package's", async () => {
    const plain = fixture("ask");
    await createConfiguredBot(plain.draft, plain.request, persistBotUpdate);
    const ready = fixture("ask");
    ready.draft.chooseRole("inbox");
    await createConfiguredBot(ready.draft, ready.request, persistBotUpdate);
    const packaged = fixture("ask");
    packaged.draft.choosePreset({ id: "starter", notes: [], skills: [] });
    await createConfiguredBot(packaged.draft, packaged.request, persistBotUpdate);
    expect([plain, ready, packaged].map((one) => (one.bodies[0] as { model?: string }).model)).toEqual(["new", "inbox", undefined]);
  });

  it("sends the list left after a connection was taken out, for that model only", async () => {
    const sent = (one: ReturnType<typeof fixture>) => one.bodies[0] as { model?: string; connections?: string[] };
    const left = fixture("ask");
    left.draft.leave("inbox", ["email"]);
    left.draft.chooseRole("inbox");
    await createConfiguredBot(left.draft, left.request, persistBotUpdate);
    expect(sent(left)).toMatchObject({ model: "inbox", connections: ["email"] });
    const changed = fixture("ask");
    changed.draft.leave("inbox", ["email"]);
    await createConfiguredBot(changed.draft, changed.request, persistBotUpdate);
    expect(sent(changed)).not.toHaveProperty("connections");
  });

  it("sets the chosen audience in the first creation request", async () => {
    const f = fixture("ask");
    await createConfiguredBot(f.draft, f.request, persistBotUpdate, "admins");
    expect(f.events[0]).toBe("POST /api/bots");
    expect(f.bodies[0]).toMatchObject({ visibility: "admins", useDefaults: false });
  });

  it("names who a new team bot reports to in the creation request, and nobody anywhere else", async () => {
    const team = fixture("ask");
    await createConfiguredBot(team.draft, team.request, persistBotUpdate, undefined, "bob@acme.test");
    expect(team.bodies[0]).toMatchObject({ reportsTo: "bob@acme.test" });
    const solo = fixture("ask");
    await createConfiguredBot(solo.draft, solo.request, persistBotUpdate);
    expect(solo.bodies[0]).not.toHaveProperty("reportsTo");
  });

  it("applies tool restrictions atomically before a new bot is published", async () => {
    const f = fixture("ask");
    f.draft.patch({ toolScope: { allow: [], deny: ["mcp:mail:send"] } });
    await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).toMatchObject({ settings: { toolScope: { allow: [], deny: ["mcp:mail:send"] } } });
    expect(f.events).toEqual(["POST /api/bots"]);
  });

  it("keeps the server-completed workspace effort when applying draft settings", async () => {
    const selection = { instanceId: "claude", model: "sonnet", effort: "high" as const };
    const f = fixture("ask", 0, selection);
    f.draft.setModel({ instanceId: selection.instanceId, model: selection.model });
    const result = await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).toMatchObject({ modelSelection: { instanceId: "claude", model: "sonnet" }, requireAvailableModel: true });
    expect(f.bodies[0]).not.toHaveProperty("settings.modelSelection");
    expect(f.events).toEqual(["POST /api/bots"]);
    expect(result.bot.modelSelection).toEqual(selection);
  });

  it("asks for no AI when none is set up, so the server makes the bot without one", async () => {
    const f = fixture("ask");
    f.draft.setModel({ instanceId: "", model: "" });
    await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(f.bodies[0]).not.toHaveProperty("modelSelection");
    expect(f.bodies[0]).not.toHaveProperty("requireAvailableModel");
    expect(f.events).not.toContain("DELETE /api/bots/created");
  });

  for (const mode of ["ask", "auto"] as const) {
    it(`commits ${mode} settings without reapplying the template`, async () => {
      const f = fixture(mode);
      const result = await createConfiguredBot(f.draft, f.request, persistBotUpdate);
      expect(f.bodies[0]).toMatchObject({ useDefaults: false, name: "Fixture" });
      expect(result.bot).toMatchObject({ approvalMode: mode, notifications: false });
      expect(result.warnings).toEqual([]);
      expect(f.events).not.toContain("DELETE /api/bots/created");
    });
  }

  it("applies Full to the bot and its first thread over the API", async () => {
    const f = fixture("full");
    const result = await createConfiguredBot(f.draft, f.request, persistBotUpdate);
    expect(result.bot).toMatchObject({ approvalMode: "full" });
    expect(f.events).toEqual(["POST /api/bots", "PATCH /api/bots/created/tasks/initial"]);
    expect(f.bodies[0]).toMatchObject({ settings: { approvalMode: "full" } });
    expect(f.bodies[1]).toEqual({ approvalMode: "full" });
    for (const body of f.bodies) expect(body).not.toHaveProperty("confirmFullAccess");
  });

  it("refuses Custom without bots.trust and removes the half-made bot", async () => {
    const f = fixture("custom");
    await expect(createConfiguredBot(f.draft, f.request, persistBotUpdate)).rejects.toThrow("server administrator");
    expect(f.events).toEqual(["POST /api/bots", "DELETE /api/bots/created"]);
    expect(f.bodies[0], "asking until it is raised").toMatchObject({ settings: { approvalMode: "ask" } });
  });

  it("rolls back when the first conversation's approval save fails", async () => {
    const f = fixture("full", 1);
    await expect(createConfiguredBot(f.draft, f.request, persistBotUpdate)).rejects.toThrow("Grant rejected");
    expect(f.events.at(-1)).toBe("DELETE /api/bots/created");
  });

  it("does not set the initial thread when the bot was made at another level", async () => {
    const f = fixture("full");
    const lower = (async (path: string, init?: RequestInit) => {
      const answer = await f.request<{ bot: Bot }>(path, init);
      return { bot: { ...answer.bot, approvalMode: "ask" } };
    }) as typeof api;
    await expect(createConfiguredBot(f.draft, lower, persistBotUpdate)).rejects.toThrow("was not granted");
    expect(f.events).toEqual(["POST /api/bots", "DELETE /api/bots/created"]);
  });

  describe("a template with memory, skills and a routine", () => {
    const skill = (name: string) => ({ name, description: "", warnings: [], source: `local:${name}`, text: `---\nname: ${name}\n---\n`, enabled: true });
    const routine = { name: "Morning check", prompt: "Check the inbox", schedule: { type: "daily" as const, time: "09:00", weekdays: [1, 2, 3, 4, 5] } };
    function templated(failing?: string) {
      const draft = new BotCreationDraft({
        profile: { name: "Fixture" },
        memory: { "MEMORY.md": "index", "memory/notes.md": "notes" },
        skills: [skill("first-skill"), skill("second-skill")],
        routines: [routine],
      }, vi.fn());
      const events: string[] = [];
      const open = new Set<string>();
      let widest = 0;
      const request = vi.fn(async (path: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const event = `${init?.method} ${path}${body.path ? ` ${body.path}` : path.endsWith("/skill-template") ? ` ${body.name}` : ""}`;
        events.push(event);
        open.add(event);
        widest = Math.max(widest, open.size);
        await new Promise((resolve) => setTimeout(resolve, 0));
        open.delete(event);
        if (event === failing) throw new Error("Refused");
        if (path === "/api/routines") return { routine: { id: "routine-1" } };
        return { bot: { ...draft.bot, id: "created", threadId: "initial", approvalMode: "ask" } };
      }) as unknown as typeof api;
      return { draft, events, request, widest: () => widest };
    }
    const setup = ["PUT /api/bots/created/memory/file MEMORY.md", "PUT /api/bots/created/memory/file memory/notes.md",
      "POST /api/bots/created/skill-template first-skill", "POST /api/bots/created/skill-template second-skill", "POST /api/routines"];

    it("sends each file once, each kind in its own order, the kinds side by side", async () => {
      const f = templated();
      const result = await createConfiguredBot(f.draft, f.request, persistBotUpdate);
      expect(result.warnings).toEqual([]);
      expect(f.events[0]).toBe("POST /api/bots");
      expect(f.events.at(-1)).toBe("PATCH /api/routines/routine-1");
      expect(f.events.slice(1, -1).sort()).toEqual([...setup].sort());
      const at = (event: string) => f.events.indexOf(event);
      expect(at(setup[0]!)).toBeLessThan(at(setup[1]!));
      expect(at(setup[2]!)).toBeLessThan(at(setup[3]!));
      expect(f.events.slice(1, 4).sort()).toEqual([setup[0]!, setup[2]!, setup[4]!].sort());
      expect(f.widest()).toBe(3);
    });

    it("removes the routine and the bot when a skill is refused, after every other request has answered", async () => {
      const f = templated(setup[2]);
      await expect(createConfiguredBot(f.draft, f.request, persistBotUpdate)).rejects.toThrow("Refused");
      expect(f.events.slice(-2)).toEqual(["DELETE /api/routines/routine-1", "DELETE /api/bots/created"]);
      expect(f.events).not.toContain(setup[3]);
      expect(f.events).toContain(setup[1]);
      expect(f.events).not.toContain("PATCH /api/routines/routine-1");
    });

    it("turns a routine on only after its mandate is chosen, and leaves it off when the person cancels", async () => {
      for (const chosen of [true, false]) {
        const f = templated();
        const asked: string[] = [];
        await createConfiguredBot(f.draft, f.request, persistBotUpdate, undefined, undefined, undefined, async (id, name) => {
          asked.push(`${id} ${name} after ${f.events.filter((event) => event.startsWith("PATCH /api/routines")).length}`);
          return chosen;
        });
        expect(asked).toEqual(["routine-1 Morning check after 0"]);
        expect(f.events.includes("PATCH /api/routines/routine-1"), String(chosen)).toBe(chosen);
      }
    });

    it("removes the bot when a memory file is refused", async () => {
      const f = templated(setup[0]);
      await expect(createConfiguredBot(f.draft, f.request, persistBotUpdate)).rejects.toThrow("Refused");
      expect(f.events.slice(-2)).toEqual(["DELETE /api/routines/routine-1", "DELETE /api/bots/created"]);
      expect(f.events).not.toContain(setup[1]);
    });
  });
});
