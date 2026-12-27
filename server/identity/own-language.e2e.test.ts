// A person's own language on the real server in server mode: kept on the account, read by both session routes, and
// changed by that person alone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const languageOf = async (server: IdentityServer, cookie: string) => [
  (await server.answer("GET", "/api/identity/me", cookie)).body.language,
  (await server.answer("GET", "/api/auth/session", cookie)).body.language,
];
const choose = (server: IdentityServer, cookie: string | undefined, body: unknown) =>
  server.answer("POST", "/api/identity/me/language", cookie, {}, body);

describe("a person's own language on a server", () => {
  let server: IdentityServer;
  let ana: string, bia: string;

  beforeAll(async () => {
    server = await startIdentityServer();
    ana = server.cookieFor([]);
    bia = server.cookieFor([]);
  }, 120_000);
  afterAll(async () => { await server?.stop(); });

  it("is automatic until the person picks one", async () => {
    expect(await languageOf(server, ana)).toEqual(["", ""]);
  });

  it("is changed by the person, for themselves only, and can go back to automatic", async () => {
    const saved = await choose(server, ana, { language: "pt-br" });
    expect([saved.status, saved.body.language]).toEqual([200, "pt-br"]);
    expect(await languageOf(server, ana)).toEqual(["pt-br", "pt-br"]);
    expect(await languageOf(server, bia)).toEqual(["", ""]);
    expect((await choose(server, ana, { language: "" })).status).toBe(200);
    expect(await languageOf(server, ana)).toEqual(["", ""]);
  });

  it("keeps the pick under the code the app's language list uses, whatever case it came in", async () => {
    for (const [sent, kept] of [["pt-BR", "pt-br"], ["pt", "pt-br"], ["en", "en"]]) {
      expect((await choose(server, ana, { language: sent })).body.language, sent).toBe(kept);
      expect(await languageOf(server, ana)).toEqual([kept, kept]);
    }
    expect((await choose(server, ana, { language: "" })).status).toBe(200);
  });

  it("refuses what is not a language tag, another person's id, and nobody", async () => {
    for (const body of [{ language: "português" }, { language: "x".repeat(17) }, { language: 7 }, {}, { language: "en", personId: "other" }]) {
      expect((await choose(server, ana, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await choose(server, undefined, { language: "en" })).status).toBe(401);
    expect(await languageOf(server, ana)).toEqual(["", ""]);
  });

  it("greets the creator of a new bot in the language of their account", async () => {
    const greetingOf = async (name: string, extra: Record<string, unknown> = {}) => {
      const made = await server.answer("POST", "/api/bots", server.ownerCookie(), {}, { name, ...extra });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const bot = made.body.bot as { id: string; threadId: string; messages: Array<{ text: string; setupChoices?: string[] }> };
      const asked = await server.answer("POST", `/api/bots/${bot.id}/setup-request`, server.ownerCookie(), {}, { threadId: bot.threadId });
      return { ...bot.messages[0]!, setUp: (asked.body.message as { text: string } | undefined)?.text };
    };
    expect((await choose(server, server.ownerCookie(), { language: "pt-br" })).status).toBe(200);
    for (const [name, extra] of [["Privado", {}], ["Aberto", { visibility: "everyone" }]] as const) {
      const greeting = await greetingOf(name, extra);
      expect(greeting.text).toContain(`eu sou ${name}. O que você gostaria`);
      expect(greeting.setupChoices?.[0]).toBe("Pesquisar e aprofundar temas");
      expect(greeting.setUp).toMatch(/^Ótimo\. Me conte/);
    }
    expect((await choose(server, server.ownerCookie(), { language: "en" })).status).toBe(200);
    expect((await greetingOf("Scout")).text).toContain("I'm Scout. What would you like me to do?");
  });
});
