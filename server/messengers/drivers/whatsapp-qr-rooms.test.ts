import { EventEmitter } from "node:events";
import type { GroupMetadata, WASocket } from "baileys";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LineSays } from "./whatsapp-qr-link.ts";
import { createRooms } from "./whatsapp-qr-rooms.ts";

const GROUP = "120363000000000001@g.us", US = "90000000000001@lid", ANA = "90000000000002@lid";

function fake() {
  const ev = new EventEmitter(), said: LineSays[] = [];
  let admin = false, asked = 0;
  const groupMetadata = async (id: string) => { asked += 1; return { id, subject: "Pedidos", participants: [{ id: ANA }, { id: US, admin: admin ? "admin" : null }] } as unknown as GroupMetadata; };
  const rooms = createRooms({ socket: () => ({ ev, groupMetadata }) as unknown as WASocket, say: (what) => said.push(what), me: () => ({ id: "5511900000001@s.whatsapp.net", lid: US }) });
  rooms.watch();
  return { ev, said, rooms, asked: () => asked, admin: () => { admin = true; } };
}
const settled = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("who is in a group of WhatsApp", () => {
  it("is asked once and serves for five minutes, or until someone comes or goes", async () => {
    const f = fake();
    await f.rooms.roster(GROUP);
    await f.rooms.roster(GROUP);
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    await f.rooms.roster(GROUP);
    expect(f.asked()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await f.rooms.roster(GROUP);
    expect(f.asked()).toBe(2);
    f.ev.emit("group-participants.update", { id: GROUP, author: ANA, participants: [{ id: "90000000000003@lid" }], action: "add" });
    await f.rooms.roster(GROUP);
    expect(f.asked()).toBe(3);
  });

  it("decides whether the account writes where only administrators do", async () => {
    const f = fake();
    f.ev.emit("groups.update", [{ id: GROUP, announce: true }]);
    await settled();
    expect(f.said).toEqual([{ say: "room", id: GROUP, what: "state", writes: false }]);
    f.admin();
    f.ev.emit("group-participants.update", { id: GROUP, author: ANA, participants: [{ id: US }], action: "promote" });
    await settled();
    expect(f.said.at(-1)).toMatchObject({ writes: true });
  });

  it("says who came in, from the notice the library writes, with the phone apart", () => {
    const f = fake();
    const notice = (type: number, participants: object[]) => f.ev.emit("messages.upsert", { type: "append", messages: [{ key: { remoteJid: GROUP, id: "N1" }, messageStubType: type, messageTimestamp: 1_798_400_000, messageStubParameters: participants.map((one) => JSON.stringify(one)) }] });
    notice(27, [{ id: ANA, phoneNumber: "5511900000002@s.whatsapp.net" }, { id: US }]);
    for (const type of [28, 29, 30, 32]) notice(type, [{ id: ANA }]);
    expect(f.said).toEqual([{ say: "entered", id: GROUP, entries: [{ id: "join/N1/90000000000002", at: 1_798_400_000_000, from: { id: "90000000000002", aliases: [expect.any(String)], phone: "+5511900000002" } }] }]);
  });

  it("writes in none that WhatsApp suspended, administrator or not", async () => {
    const f = fake();
    f.admin();
    f.ev.emit("groups.update", [{ id: GROUP, suspended: true }]);
    await settled();
    expect(f.said.at(-1)).toMatchObject({ writes: false });
    f.ev.emit("groups.update", [{ id: GROUP, suspended: false }]);
    await settled();
    expect(f.said.at(-1)).toMatchObject({ writes: true });
  });
});
