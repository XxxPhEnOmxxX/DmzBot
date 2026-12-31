import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

let server: IdentityServer, owner: string, ana: string;
const ok = async (cookie: string, method: string, path: string, body?: unknown): Promise<any> => {
  const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
  expect(status, `${method} ${path} ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
};
const exported = async (): Promise<any> => ok(owner, "POST", "/api/teams/export", { format: "backup" });
const model = { instanceId: "claude", model: "claude-sonnet-5-5" };

beforeAll(async () => {
  server = await startIdentityServer({});
  owner = server.ownerCookie();
  ana = server.cookieFor(["bots.create", "rooms.create"]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("export with a room of another person's private bot", () => {
  it("leaves the room out whole, and what it writes imports", async () => {
    const own = (await ok(owner, "POST", "/api/bots", { name: "Cotador", modelSelection: model })).bot;
    const readable = (await ok(owner, "POST", "/api/groups", { name: "Sala aberta", memberIds: [own.id] })).group;
    const before = await exported();
    expect(before.groups.map((group: any) => [group.name, group.tasks.length])).toEqual([["Sala aberta", 1]]);

    const hers = (await ok(ana, "POST", "/api/bots", { name: "Da Ana", modelSelection: model })).bot;
    const room = (await ok(ana, "POST", "/api/groups", { name: "Sala secreta", memberIds: [hers.id] })).group;
    await ok(ana, "PATCH", `/api/groups/${room.id}`, { bulletin: "mural reservado" });
    await ok(ana, "POST", `/api/groups/${room.id}/messages`, { text: "preco dos parafusos" });

    const file = await exported();
    const text = JSON.stringify(file);
    for (const hidden of ["Sala secreta", "mural reservado", "parafusos", room.id, room.threadId]) expect(text).not.toContain(hidden);
    expect(file.groups.map((group: any) => group.key)).toEqual([readable.id]);
    // Bots left out are counted, as before; nothing counts or names a room.
    expect(file.warnings.join(" ")).not.toMatch(/room/i);

    const imported = await ok(owner, "POST", "/api/teams/import", file);
    expect(imported.groups.map((group: any) => group.name)).toEqual(["Sala aberta 2"]);
  }, 180_000);
});
