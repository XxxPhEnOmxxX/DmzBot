// A group saved as a team template (2026-12-13-11 F6b): the group's own bots, never those of a group below (Q855), and
// nothing of the group itself: no context, no people.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Json = Record<string, any>;
let server: IdentityServer;
let owner: string, gina: string;
let south: string;

const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body ?? {});
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Json> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const files = (folder: string): string[] => readdirSync(folder).flatMap((name) => {
  const path = join(folder, name);
  return statSync(path).isDirectory() ? files(path) : [path];
});

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
  const unit = async (name: string, parentId?: string) => ((await ok(owner, "POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit as Json).id as string;
  south = await unit("Sul");
  const desk = await unit("Balcão", south);
  const me = (await ok(gina, "GET", "/api/identity/me")).person as { id: string };
  await ok(owner, "PUT", `/api/org/units/${south}/people/${me.id}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/org/units/${desk}/people/${me.id}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/org/units/${south}/context`, { text: "SECRETCONTEXT of the south" });
  for (const [name, unitId] of [["Caixa", south], ["Estoque", south], ["Filial", desk]] as const) {
    const bot = (await ok(owner, "POST", "/api/bots", { name })).bot as Json;
    await ok(owner, "PUT", `/api/bots/${bot.id}/unit`, { unitId });
  }
}, 180_000);
afterAll(async () => { await server?.stop(); });

describe("a group saved as a template", () => {
  it("takes the group's own bots and nothing of the group or of the groups below", async () => {
    const card = await ok(owner, "POST", "/api/share/export", { group: south });
    expect(card.scope).toBe("department");
    expect((card.counts as Json).bots).toBe(2);
    expect(card.name).toBe("Sul");
    const { details } = await ok(owner, "GET", `/api/share/${card.id}`);
    const written = JSON.stringify(details) + JSON.stringify(card);
    expect(written).not.toContain("Filial");
    expect(written).not.toContain("SECRETCONTEXT");
  }, 60_000);

  it("is refused for a group that is not there, or one without bots", async () => {
    expect((await call(owner, "POST", "/api/share/export", { group: "nope" })).status).toBe(404);
    const empty = ((await ok(owner, "POST", "/api/org/units", { name: "Vazio" })).unit as Json).id as string;
    expect((await call(owner, "POST", "/api/share/export", { group: empty })).status).toBe(400);
  }, 60_000);
});
