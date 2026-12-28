import { expect, it, vi } from "vitest";

import { changeField, type Changed } from "./field-change";

/** A field as the server keeps it. */
function server<T>(first: T) {
  let kept = first;
  return { read: vi.fn(async () => kept), write: vi.fn(async (value: T) => { kept = value; }), now: () => kept, set: (value: T) => { kept = value; } };
}
const done = <T,>(changed: Changed<T>) => { if (!("undo" in changed)) throw new Error(changed.refused); return changed; };

it("writes at once, and undoes back to what was there", async () => {
  const title = server("Compras");
  const { undo } = done(await changeField({ field: "a:title", ...title, to: "Cotações" }));
  expect(title.now()).toBe("Cotações");
  expect(await undo()).toBe("undone");
  expect(title.now()).toBe("Compras");
});

it("does not undo over what someone else wrote", async () => {
  const title = server("Compras");
  const { undo } = done(await changeField({ field: "b:title", ...title, to: "Cotações" }));
  title.set("Suprimentos");
  expect(await undo()).toBe("changed-since");
  expect(title.now()).toBe("Suprimentos");
  expect(title.write).toHaveBeenCalledTimes(1);
});

it("compares lists and objects by what they hold", async () => {
  const servers = server<{ on: string[]; by?: Record<string, number> }>({ on: ["estoque"], by: { x: 1, y: 2 } });
  const { undo } = done(await changeField({ field: "c:mcp", ...servers, to: { on: [], by: { x: 1, y: 2 } } }));
  servers.set({ by: { y: 2, x: 1 }, on: [] });
  expect(await undo()).toBe("undone");
  expect(servers.now().on).toEqual(["estoque"]);
});

it("takes the value as the server kept it, when it says", async () => {
  const title = server("Compras");
  const write = async (value: string) => { title.set(value.trim()); return value.trim(); };
  const { undo } = done(await changeField({ field: "d:title", read: title.read, write, to: " Cotações " }));
  expect(await undo()).toBe("undone");
  expect(title.now()).toBe("Compras");
});

it("gives back the server's value when it refuses", async () => {
  const title = server("Compras");
  const changed = await changeField({ field: "e:title", read: title.read, write: async () => { title.set("Suprimentos"); throw new Error("Só quem edita muda isto."); }, to: "Cotações" });
  expect(changed).toEqual({ refused: "Só quem edita muda isto.", value: "Suprimentos" });
});

it("says so when not even the value can be read", async () => {
  const read = async (): Promise<string> => { throw new Error("Sem conexão."); }, write = vi.fn();
  expect(await changeField({ field: "f:title", read, write, to: "x" })).toEqual({ refused: "Sem conexão." });
  expect(write).not.toHaveBeenCalled();
});

it("says why an undo failed, and lets it be tried again", async () => {
  const title = server("Compras");
  const { undo } = done(await changeField({ field: "g:title", ...title, to: "Cotações" }));
  title.write.mockRejectedValueOnce(new Error("Sem conexão."));
  expect(await undo()).toEqual({ failed: "Sem conexão." });
  expect(title.now()).toBe("Cotações");
  expect(await undo()).toBe("undone");
});

it("undoes only the last of two changes, even when the second starts before the first lands", async () => {
  const title = server("um");
  const [first, second] = await Promise.all([changeField({ field: "h:title", ...title, to: "dois" }), changeField({ field: "h:title", ...title, to: "três" })]);
  expect(title.now()).toBe("três");
  expect(await done(first).undo()).toBe("changed-since");
  expect(await done(second).undo()).toBe("undone");
  expect(title.now()).toBe("dois");
});

it("works a change out from what is there now, and writes nothing when that cannot be read", async () => {
  const people = server(["ana", "bia"]);
  const without = (name: string) => (now: string[]) => now.filter((one) => one !== name);
  await Promise.all(["ana", "bia"].map((name) => changeField({ field: "k:people", ...people, to: without(name) })));
  expect(people.now()).toEqual([]);
  people.read.mockRejectedValueOnce(new Error("no answer"));
  expect(await changeField({ field: "k:people", ...people, to: without("ana") })).toEqual({ refused: "no answer" });
  expect(people.write).toHaveBeenCalledTimes(2);
});

it("tells the write what it goes over, in the change and in its undo", async () => {
  const title = server("um");
  await done(await changeField({ field: "l:title", ...title, to: "dois" })).undo();
  expect(title.write.mock.calls).toEqual([["dois", "um"], ["um", "dois"]]);
});

it("undoes once, however many times it is asked", async () => {
  const title = server("um");
  const { undo } = done(await changeField({ field: "i:title", ...title, to: "dois" }));
  expect(await Promise.all([undo(), undo()])).toEqual(["undone", "undone"]);
  title.set("dois");
  expect(await undo()).toBe("undone");
  expect(title.now()).toBe("dois");
  expect(title.write).toHaveBeenCalledTimes(2);
});

it("keeps one field from waiting for another", async () => {
  const slow = server("um"), quick = server("um");
  let land = () => {};
  const waiting = changeField({ field: "j:slow", read: slow.read, write: () => new Promise<void>((resolve) => { land = resolve; }), to: "dois" });
  done(await changeField({ field: "j:quick", ...quick, to: "dois" }));
  expect(quick.now()).toBe("dois");
  land();
  await waiting;
});
