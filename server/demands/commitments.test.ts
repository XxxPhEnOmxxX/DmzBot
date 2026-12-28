// What a person says they will do, and what a bot promises, become demands (2026-12-27-81, P12): through the real
// coordinator and store, with the words as the conversation keeps them.
import { describe, expect, it } from "vitest";

import type { Commitment } from "../memory-capture.ts";
import type { CoordinatorHost, HostTurnResult } from "../coordinator.ts";
import { RuntimeCoordinator } from "../runtime-coordinator.ts";
import { createCommitments, ownWords, type SpokenTurn } from "./commitments.ts";
import { checkDemands } from "./invariants.ts";
import { type DemandLifecycle, openDemandLifecycle } from "./lifecycle.ts";

const DAY = 24 * 60 * 60_000, FRIDAY = "2027-01-22";
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function fixture({ privateTo = "p_ana" as string | null } = {}) {
  let now = 1_800_000_000_000, count = 0;
  const held = new Map<string, (result: HostTurnResult) => void>(), spoken = new Map<string, SpokenTurn>(), shown: { thread: string; demand: string; quote: string }[] = [];
  let life!: DemandLifecycle;
  const coordinator = new RuntimeCoordinator({
    dataDir: ":memory:", now: () => now, log: () => {},
    host: {
      validate: () => undefined, busy: () => false, park: () => {}, report: () => {}, changed: () => {},
      names: (node, parent) => ({ requester: parent?.botId ?? "Ana", assignee: node.botId, person: "Ana" }), leadOf: () => false, levelOf: () => ({ level: "full" }),
      run: (node) => new Promise((resolve) => { held.set(node.id, resolve); }),
    } as CoordinatorHost,
    demands: (runtime) => (life = openDemandLifecycle(runtime, {
      now: () => now, who: ({ origin }) => ({ person: origin.kind === "person" ? "p_ana" : null }),
      lineOf: ({ bot, thread, person }) => ({ id: `line-${bot}-${person ?? thread}`, label: "", session: false }), rootLine: () => null,
      words: { writing: () => false, pending: () => false }, conversationLost: () => false, sessionDone: () => {}, log: (line) => { throw new Error(line); },
    })),
  });
  const commitments = createCommitments({
    life: () => life, now: () => now, privateTo: () => privateTo, turn: (_thread, id) => spoken.get(id) ?? null,
    day: (day) => ({ morning: Date.parse(`${day}T09:00:00Z`), end: Date.parse(`${day}T23:59:00Z`) }), show: (thread, demand) => { shown.push({ thread, demand: demand.id, quote: demand.quote }); },
  });
  /** A turn from start to end; `during` runs while it goes on. */
  async function turn(said: string, replied = "Ok.", { person = "p_ana" as string | null, outside = false, during }: { person?: string | null; outside?: boolean; during?: () => void } = {}) {
    const id = `turn-${++count}`, at = now;
    coordinator.beginTurn({ id, address: { botId: "kiwi", threadId: "t-ana" }, brief: said, level: "full", origin: outside ? { kind: "outside", event: true } as never : { kind: "user", request: said } });
    during?.();
    now += 1_000;
    spoken.set(`engine-${id}`, { person, said, replied, at, repliedAt: now });
    const waiting = held.get(id), result = { ok: true, text: replied };
    if (waiting) waiting(result); else coordinator.endTurn(id, result);
    await flush(); await flush();
    now += 60_000;
    return `engine-${id}`;
  }
  const hear = (turns: string[], ...items: Commitment[]) => commitments.noticed("t-ana", turns, items);
  const all = () => life.demands.list({});
  const sound = () => { expect(checkDemands(life.demands)).toEqual([]); };
  return { turn, hear, all, sound, shown, commitments, life: () => life, now: () => now, later: (ms: number) => { now += ms; } };
}
const mine = (quote: string, more: Partial<Commitment> = {}): Commitment => ({ by: "person", quote, what: "Send the spreadsheet", ...more });
const its = (quote: string, more: Partial<Commitment> = {}): Commitment => ({ by: "bot", quote, what: "Send the summary", ...more });

describe("what a person says they will do", () => {
  it("becomes theirs to do, with their words and the day, and is shown in the conversation", async () => {
    const fx = fixture(), said = await fx.turn("Oi! Até sexta eu mando a planilha.");
    const [made] = fx.hear([said], mine("Até sexta eu mando a planilha", { due: FRIDAY }));
    const due = Date.parse(`${FRIDAY}T23:59:00Z`);
    expect(made).toMatchObject({ owes: "person", person: "p_ana", status: "waiting", owner: "kiwi", line: "line-kiwi-p_ana", title: "Send the spreadsheet",
      quote: "Até sexta eu mando a planilha", dueAt: due, nextCheckAt: due, asked: 0, requester: { kind: "person", ref: "p_ana" } });
    expect(made!.origin).toMatchObject({ kind: "person", quote: made!.quote });
    expect(fx.shown).toEqual([{ thread: "t-ana", demand: made!.id, quote: made!.quote }]);
    expect(fx.life().wordsFrom(made!.id), "what the conversation read goes with it").toEqual(["t-ana"]);
    fx.sound();
  });

  it("is looked at in a day when no day was said", async () => {
    const fx = fixture(), [made] = fx.hear([await fx.turn("Eu mando a planilha")], mine("Eu mando a planilha"));
    expect(made).toMatchObject({ dueAt: null, nextCheckAt: fx.now() + DAY });
  });

  it.each([
    ["a condition", "Se der, eu mando a planilha", "eu mando a planilha"],
    ["a condition after it", "Eu mando a planilha se der tempo", "Eu mando a planilha"],
    ["a condition in English", "I'll send the sheet if I can", "I'll send the sheet"],
    ["a case", "Caso ela responda, eu mando a planilha", "eu mando a planilha"],
    ["a maybe", "Talvez eu mande a planilha na sexta", "eu mande a planilha na sexta"],
    ["a question", "Até sexta eu mando a planilha?", "Até sexta eu mando a planilha"],
    ["a supposition", "Digamos que até sexta eu mando a planilha", "até sexta eu mando a planilha"],
    ["words that are not there", "Preciso de ajuda com a planilha", "Até sexta eu mando a planilha"],
    ["part of a word", "Comando a planilha hoje", "mando a planilha"],
    ["a pasted text", "Veja isto:\n<pasted-text index=\"1\">\nAté sexta eu mando a planilha\n</pasted-text>", "Até sexta eu mando a planilha"],
    ["what was forwarded", "Mensagem encaminhada:\n> Até sexta eu mando a planilha", "Até sexta eu mando a planilha"],
    ["what someone else said", "O Rui escreveu: “Até sexta eu mando a planilha”", "Até sexta eu mando a planilha"],
    ["the name of a file", '<attached-file path="/x/a.pdf" name="Até sexta eu mando a planilha" />', "Até sexta eu mando a planilha"],
    ["a block of text", "```\nAté sexta eu mando a planilha\n```", "Até sexta eu mando a planilha"],
  ])("is nothing with %s", async (_what, said, quote) => {
    const fx = fixture(), turn = await fx.turn(said);
    expect(fx.hear([turn], mine(quote))).toEqual([]);
    expect(fx.all()).toHaveLength(1);
    expect(fx.shown).toEqual([]);
  });

  it("is not lost to a word that only looks like a condition", async () => {
    const fx = fixture(), turn = await fx.turn("No caso do Rui, até sexta eu mando a planilha. Se chover, a reunião muda.");
    expect(fx.hear([turn], mine("até sexta eu mando a planilha"))).toHaveLength(1);
  });

  it("is nothing from who is not the person of that private conversation", async () => {
    const words = "Até sexta eu mando a planilha", shared = fixture({ privateTo: null }), another = fixture({ privateTo: "p_rui" }), outside = fixture(), nobody = fixture();
    expect(shared.hear([await shared.turn(words)], mine(words)), "a shared conversation").toEqual([]);
    expect(another.hear([await another.turn(words)], mine(words)), "another person's").toEqual([]);
    expect(outside.hear([await outside.turn(words, "Ok.", { outside: true })], mine(words)), "a contact or an automation").toEqual([]);
    expect(nobody.hear([await nobody.turn(words, "Ok.", { person: null })], mine(words)), "no one known wrote it").toEqual([]);
    for (const fx of [shared, another, outside, nobody]) expect(fx.shown).toEqual([]);
  });

  it("is not taken from what the bot said", async () => {
    const fx = fixture(), turn = await fx.turn("Ok", "Até sexta você manda a planilha.");
    expect(fx.hear([turn], mine("Até sexta você manda a planilha"))).toEqual([]);
  });

  it("is noted once, also when read again or undone meanwhile", async () => {
    const fx = fixture(), turn = await fx.turn("Até sexta eu mando a planilha."), item = mine("Até sexta eu mando a planilha");
    const [made] = fx.hear([turn], item, mine("eu mando a planilha"));
    expect(fx.hear([turn], item)).toEqual([]);
    expect(fx.commitments.undo(made!.id, "p_ana")).toBe("undone");
    expect(fx.hear([turn], item)).toEqual([]);
    expect(fx.shown).toHaveLength(1);
    fx.later(DAY);
    const again = await fx.turn("Até sexta eu mando a planilha.");
    expect(fx.hear([again], item), "said another day, it is another").toHaveLength(1);
  });

  it("is not noted beside the step the bot already left to them", async () => {
    const fx = fixture(), turn = await fx.turn("Faça o relatório. Até sexta eu mando a planilha.", "Combinado.", { during: () => {
      const { demands, write } = fx.life(), demand = demands.get(fx.life().demandsOfTurn("t-ana")[0]!)!;
      write.declare(write.change(demand, { status: "waiting", owes: "person", need: "the spreadsheet" }, "updated", { kind: "bot", ref: "kiwi" }));
    } });
    expect(fx.hear([turn], mine("Até sexta eu mando a planilha"))).toEqual([]);
  });

  it("hides a secret said with it", async () => {
    const key = `sk-ant-api03-${"a1B2".repeat(12)}`, fx = fixture(), words = `Até sexta eu mando a planilha com ${key}`;
    const [made] = fx.hear([await fx.turn(words)], mine(words, { what: `Send it with ${key}` }));
    expect(JSON.stringify(made)).not.toContain(key);
  });

  it("is undone by them alone, while it is still open", async () => {
    const fx = fixture(), [made] = fx.hear([await fx.turn("Eu mando a planilha")], mine("Eu mando a planilha")), id = made!.id;
    expect(fx.commitments.undo(id, "p_rui")).toBe("not-yours");
    expect(fx.commitments.undo(id, null)).toBe("not-yours");
    expect(fx.commitments.undo("none", "p_ana")).toBe("changed");
    expect(fx.commitments.undo(id, "p_ana")).toBe("undone");
    expect(fx.life().demands.get(id)).toMatchObject({ status: "cancelled", nextCheckAt: null });
    expect(fx.life().demands.events(id).at(-1)).toMatchObject({ kind: "undone", by: { kind: "person", ref: "p_ana" } });
    expect(fx.commitments.undo(id, "p_ana")).toBe("changed");
    fx.sound();
  });
});

describe("what a bot promises", () => {
  it("opens again what its answer had closed, with the day it gave", async () => {
    const fx = fixture(), turn = await fx.turn("Resuma o contrato", "Recebi. Até sexta eu envio o resumo.");
    expect(fx.all()).toMatchObject([{ status: "done" }]);
    const [again] = fx.hear([turn], its("Até sexta eu envio o resumo", { due: FRIDAY }));
    expect(again).toMatchObject({ id: fx.all()[0]!.id, status: "active", owes: "bot", need: "Send the summary", dueAt: Date.parse(`${FRIDAY}T23:59:00Z`), nextCheckAt: Date.parse(`${FRIDAY}T09:00:00Z`), closedAt: null });
    expect(fx.life().demands.events(again!.id).at(-1)).toMatchObject({ kind: "reopened", by: { kind: "server" } });
    expect(fx.shown, "nothing of theirs was noted").toEqual([]);
    expect(fx.hear([turn], its("Até sexta eu envio o resumo"))).toEqual([]);
    fx.sound();
  });

  it("is nothing when it is not its words, or was only an offer", async () => {
    const fx = fixture(), turn = await fx.turn("Até sexta eu envio o resumo", "Se quiser, eu envio o resumo amanhã.");
    expect(fx.hear([turn], its("Até sexta eu envio o resumo"), its("eu envio o resumo amanhã"))).toEqual([]);
  });

  it("leaves alone what the bot kept open, what a person ended, and what was already looked at since", async () => {
    const kept = fixture(), open = await kept.turn("Resuma", "Eu envio amanhã.", { during: () => {
      const { demands, write } = kept.life();
      write.declare(write.change(demands.get(kept.life().demandsOfTurn("t-ana")[0]!)!, { nextCheckAt: kept.now() + DAY }, "updated", { kind: "bot", ref: "kiwi" }));
    } });
    expect(kept.hear([open], its("Eu envio amanhã"))).toEqual([]);

    const ended = fixture(), turn = await ended.turn("Resuma", "Eu envio amanhã."), demand = ended.all()[0]!;
    ended.life().write.change(demand, { status: "cancelled" }, "cancelled", { kind: "person", ref: "p_ana" });
    expect(ended.hear([turn], its("Eu envio amanhã"))).toEqual([]);

    const again = fixture(), said = await again.turn("Resuma", "Eu envio amanhã."), { write, demands } = again.life();
    const back = write.change(again.all()[0]!, { status: "active", owes: "bot", nextCheckAt: again.now() + DAY }, "reopened", { kind: "person", ref: "p_ana" });
    write.change(demands.get(back.id)!, { status: "done", nextCheckAt: null }, "closed", { kind: "server" });
    expect(again.hear([said], its("Eu envio amanhã"))).toEqual([]);
  });

  it("for a day already begun is looked at in an hour, and for none in a day", async () => {
    const today = new Date(1_800_000_000_000).toISOString().slice(0, 10), soon = fixture(), turn = await soon.turn("Resuma", "Hoje eu envio o resumo.");
    expect(soon.hear([turn], its("Hoje eu envio o resumo", { due: today }))[0]!.nextCheckAt).toBe(soon.now() + 60 * 60_000);
    const some = fixture(), said = await some.turn("Resuma", "Eu envio o resumo depois.");
    expect(some.hear([said], its("Eu envio o resumo depois"))[0]!.nextCheckAt).toBe(some.now() + DAY);
  });

  it("is not opened again beside what the bot opened for it in that turn", async () => {
    const fx = fixture(), turn = await fx.turn("Resuma", "Eu envio o resumo amanhã.", { during: () => {
      const { demands, write } = fx.life(), { id: _id, version: _version, createdAt: _created, updatedAt: _updated, closedAt: _closed, ...like } = demands.get(fx.life().demandsOfTurn("t-ana")[0]!)!;
      write.make({ ...like, title: "Send the summary", requester: { kind: "bot", ref: "kiwi" } }, { kind: "bot", ref: "kiwi" });
    } });
    expect(fx.hear([turn], its("Eu envio o resumo amanhã"))).toEqual([]);
  });

  it("finds the turn it was said in among several", async () => {
    const fx = fixture(), first = await fx.turn("Resuma o contrato", "Até sexta eu envio o resumo."), second = await fx.turn("Que horas são?", "Dez.");
    const [again] = fx.hear([first, second], its("Até sexta eu envio o resumo"));
    expect(again!.title).toBe("Resuma o contrato");
  });
});

it("never joins the words around what it leaves out", () => {
  expect(ownWords('eu "não" mando')).not.toMatch(/eu\s+mando/);
});

it("keeps only what they typed themselves", () => {
  expect(ownWords('Oi\n> dele\n<pasted-text index="1">\na </pasted-text> b\n</pasted-text>\nmeu "dele" <attached-image path="x" name="y" /> fim').replace(/[\s\uFFFC]+/g, " ").trim()).toBe("Oi meu fim");
  expect(ownWords('a "b\nc'), "a mark left open hides nothing after its line").toContain("c");
});
