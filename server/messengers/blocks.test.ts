import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { asksToReturn, asksToStop, createBlocks, wishOf } from "./blocks.ts";
import { openMessengers } from "./db.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0)) end(); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-blocks-")), store = openMessengers(dir);
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  for (const [id, channel, who] of [["lia", "a", "lia"], ["rui", "a", "rui"], ["lia-b", "b", "lia"]] as const) {
    store.db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, 1, 1)").run(id, channel, store.refOf("one", who), store.seal("contact", id, "{}"));
  }
  const rows = () => store.db.prepare("SELECT channel, why, by, at FROM blocks ORDER BY channel, why").all().map((row) => ({ ...row }));
  return { store, rows, ...createBlocks(store) };
}

describe("what asks for no more messages", () => {
  it("is one of a few phrases alone, however it is written", () => {
    for (const text of ["parar", "Parar", " PARAR. ", "“parar”", "pare!", "STOP", "Unsubscribe", "Não quero mais receber mensagens", "nao quero receber mensagens.", "pare de me mandar mensagens", "Stop messaging me"]) expect(asksToStop(text), text).toBe(true);
  });

  it("is not a sentence with the word in it, nor a word that answers other things", () => {
    for (const text of ["vou parar a máquina", "parar a máquina", "não pare", "a máquina vai parar?", "parar?", "não", "sair", "cancelar", "stop the press", "non-stop", "", "voltar"]) expect(asksToStop(text), text).toBe(false);
  });

  it("has a way back, as short", () => {
    for (const text of ["voltar", "VOLTAR.", "Start"]) expect(asksToReturn(text), text).toBe(true);
    for (const text of ["voltar amanhã", "/start", "parar", "quero voltar a máquina"]) expect(asksToReturn(text), text).toBe(false);
  });

  it("is only what they typed themselves: nothing forwarded, sent with a file or chosen on a button", () => {
    const own = { text: "parar", forwarded: false };
    expect(wishOf(own)).toBe("stop");
    expect(wishOf({ text: "voltar", forwarded: false })).toBe("return");
    expect(wishOf({ ...own, media: [] })).toBe("stop");
    for (const other of [{ forwarded: true }, { media: [{ ref: "f", kind: "image" as const }] }, { choice: "parar" }, { text: undefined }]) expect(wishOf({ ...own, ...other })).toBeNull();
  });
});

describe("a block", () => {
  it("is of one contact on one channel, and says whose it is", () => {
    const { block, standing, rows } = fixture();
    block("a", "lia", "asked", null, 5);
    expect([standing("a", "lia"), standing("a", "rui"), standing("b", "lia-b")]).toEqual([{ asked: 5, admin: false }, { asked: null, admin: false }, { asked: null, admin: false }]);
    block("a", "lia", "admin", "p_admin", 9);
    expect(standing("a", "lia")).toEqual({ asked: 5, admin: true });
    expect(rows()).toEqual([{ channel: "a", why: "admin", by: "p_admin", at: 9 }, { channel: "a", why: "asked", by: null, at: 5 }]);
  });

  it("asked again counts from the last time, and an admin's stays as it was made", () => {
    const { block, rows } = fixture();
    expect([block("a", "lia", "asked", null, 5), block("a", "lia", "asked", null, 8), block("a", "lia", "asked", null, 6)]).toEqual([true, false, false]);
    expect([block("a", "lia", "admin", "p_one", 5), block("a", "lia", "admin", "p_two", 8)]).toEqual([true, false]);
    expect(rows()).toEqual([{ channel: "a", why: "admin", by: "p_one", at: 5 }, { channel: "a", why: "asked", by: null, at: 8 }]);
  });

  it("is lifted by who made it alone", () => {
    const { block, unblock, standing } = fixture();
    block("a", "lia", "asked", null, 5);
    block("a", "lia", "admin", "p_admin", 5);
    expect(unblock("a", "lia", "admin")).toBe(true);
    expect(standing("a", "lia")).toEqual({ asked: 5, admin: false });
    expect([unblock("a", "lia", "admin"), unblock("a", "lia", "asked"), standing("a", "lia")]).toEqual([false, true, { asked: null, admin: false }]);
  });

  it("is of nobody when the contact is not of that channel", () => {
    const { block, unblock, rows } = fixture();
    expect([block("b", "lia", "admin", "p_admin"), block("a", "gone", "admin", "p_admin"), unblock("b", "lia", "admin")]).toEqual([false, false, false]);
    expect(rows()).toEqual([]);
  });
});
