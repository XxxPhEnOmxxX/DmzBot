import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import "../server-line-packs.ts";
import { serverLine } from "../server-lines.ts";
import { BOT_TOOLS } from "./bot-tools.ts";
import { createChanges, type NewChange, type StoredOperation } from "./changes.ts";
import { createHistory, DESCRIBED, PAGE, type HistoryReader } from "./history.ts";

let identity: ReturnType<typeof temporaryIdentity>, changes: ReturnType<typeof createChanges>;
let gone: Set<string>;

beforeEach(() => { identity = temporaryIdentity(); changes = createChanges(identity.db); gone = new Set(); });
afterEach(() => identity.close());

const PEOPLE: Record<string, string> = { boss: "Bia", gina: "Gina", ze: "Zé" };
const NAMES: Record<string, string> = {
  "unit:pay": "Contas", "unit:tax": "Fiscal", "bot:till": "Caixa", "bot:desk": "Mesa", [`person:${personKeyOf("ze")}`]: "Zé", [`person:${personKeyOf("boss")}`]: "Bia",
};

interface Who { id: string; may?: Permission[]; sees?: string[]; manages?: string[]; links?: Record<string, "seen" | "ended"> }
const reader = ({ id, may = [], sees = [], manages = [], links = {} }: Who): HistoryReader => ({
  id, may: (permission) => may.includes(permission), seen: new Map(sees.map((node) => [node, NAMES[node] ?? node])),
  manages: new Set(manages), link: (link) => links[link] ?? "hidden",
});
const history = () => createHistory({
  changes, gone: (node) => gone.has(node), personName: (id) => PEOPLE[id] ?? null, say: () => (key, params) => serverLine(undefined, key, params),
});
const EVERY = Object.keys(NAMES);
const boss: Who = { id: "boss", may: ["org.manage", "bots.manage", "connectors.manage"], sees: EVERY, manages: ["pay", "tax"] };
/** Answers for Fiscal alone, and sees nothing of Contas. */
const gina: Who = { id: "gina", sees: ["unit:tax", "bot:desk", `person:${personKeyOf("ze")}`], manages: ["tax"] };

const did = (operations: StoredOperation[], more: Partial<NewChange> = {}) =>
  changes.recordChange({ by: "boss", via: "screen", operations, undo: operations, orgVersion: 1, touched: [{ key: "x", after: 1 }], ...more });
const read = (who: Who, ask: { node?: string; before?: string; ids?: string[] } = {}) => history().read(reader(who), ask);
const lines = (who: Who) => read(who).rows.flatMap((row) => row.lines);

describe("the history of changes", () => {
  it("says, newest first, who did what, by which way, with today's names", () => {
    did([{ op: "create_group", name: "Old name", id: "pay" }]);
    did([{ op: "move_bot", bot: "till", group: "tax", subgroups: false }], { via: "bot", botId: "desk" });
    const { rows } = read(boss);
    expect(rows.map((row) => [row.by, row.via, row.bot, row.lines, row.node])).toEqual([
      ["Bia", "bot", "Mesa", ['Moved Caixa to "Fiscal".'], "bot:till"],
      ["Bia", "screen", undefined, ['Created the group "Contas".'], "unit:pay"],
    ]);
    expect(rows[0]!.undoable).toBe(true);
  });

  it("leaves out, without counting, a change on what the person does not see: no name, no author, no time", () => {
    did([{ op: "move_bot", bot: "till", group: "pay", subgroups: false }]);
    did([{ op: "activate_unit", group: "pay" }]);
    expect(read(gina)).toEqual({ rows: [] });
  });

  it("tells a group's manager what touched the group, the bot that left it included, and only that of a change", () => {
    did([{ op: "move_bot", bot: "desk", group: "none", subgroups: false }], { undo: [{ op: "move_bot", bot: "desk", group: "tax" }] });
    did([{ op: "activate_unit", group: "tax" }, { op: "activate_unit", group: "pay" }]);
    expect(lines(gina)).toEqual(['Activated the group "Fiscal".', "Took Mesa out of its group."]);
    // Undoing it would tell of the part they do not see.
    expect(read(gina).rows.map((row) => row.undoable)).toEqual([false, true]);
  });

  it("gives a change the person made only while they still see what it touched", () => {
    did([{ op: "arrange", node: "bot:till", parent: "company", after: null }], { by: "gina" });
    expect(lines(gina)).toEqual([]);
    expect(lines({ ...gina, sees: ["bot:till"] })).toEqual(["Moved Caixa on the map."]);
  });

  it("shows what only a node's manager or the author reads to nobody else", () => {
    did([{ op: "set_bot_app", bot: "till", app: "mail", blocked: true }]);
    did([{ op: "pause", node: "bot:till", paused: true }]);
    expect(lines({ ...boss, id: "ze" })).toEqual([]);
    expect(lines(boss)).toEqual(["Paused Caixa.", "Changed the apps of Caixa."]);
  });

  it("gives, of the ids asked for, only the rows the person reads, however old", () => {
    const first = did([{ op: "pause", node: "bot:till", paused: true }]), hidden = did([{ op: "activate_unit", group: "pay" }]);
    for (let n = 0; n <= PAGE; n++) did([{ op: "activate_unit", group: "tax" }]);
    expect(read(boss, { ids: [first, "nothing"] }).rows.map(({ id }) => id)).toEqual([first]);
    expect(read(gina, { ids: [hidden] })).toEqual({ rows: [] });
  });

  it("names the people of a group only to who reads them there", () => {
    did([{ op: "add_person", group: "tax", person: "ze", role: "member" }]);
    expect(lines(gina)).toEqual(['Put Zé in "Fiscal".']);
    expect(lines({ ...gina, id: "ze", manages: [] })).toEqual([]);
  });

  it("shows a grant of a resource only to who releases resources", () => {
    did([{ op: "release_resource", family: "mcp", name: "notas", node: "unit:tax" }]);
    expect(lines(gina)).toEqual([]);
    expect(lines({ ...gina, may: ["connectors.manage"] })).toEqual(['Released notas to "Fiscal".']);
    expect(lines({ ...boss, may: ["org.manage"] })).toEqual([]);
  });

  it("shows a link to an admin and to who sees it, and a link that ended to the admin and to who made or ended it", () => {
    did([{ op: "create_agent_link", link: "l1", from: { kind: "group", id: "tax" }, to: { kind: "bot", id: "desk" } }], { by: "ze" });
    const owner = { ...gina, manages: [] };
    expect(lines(owner)).toEqual([]);
    expect(lines({ ...owner, links: { l1: "seen" as const } })).toEqual(['Linked "Fiscal" to Mesa.']);
    expect(lines({ ...boss, links: { l1: "seen" as const } })).toEqual(['Linked "Fiscal" to Mesa.']);
    // Live, and not shown to them on the screen.
    expect(lines(boss)).toEqual([]);
    expect(lines({ ...boss, links: { l1: "ended" as const } })).toEqual(['Linked "Fiscal" to Mesa.']);
    expect(lines({ ...owner, links: { l1: "ended" as const } })).toEqual([]);
  });

  it("says what is gone without its name, to who made the change or manages the structure", () => {
    gone = new Set(["bot:old"]);
    did([{ op: "move_bot", bot: "old", group: "tax", subgroups: false }]);
    expect(lines(boss)).toEqual(['Moved a deleted bot to "Fiscal".']);
    expect(lines({ ...gina, manages: [] })).toEqual([]);
  });

  it("keeps the line of a deleted bot for who answers for a group that change touched, and for no one else", () => {
    gone = new Set(["bot:old"]);
    did([{ op: "move_bot", bot: "old", group: "tax", subgroups: false }]);
    did([{ op: "move_bot", bot: "old", group: "none", subgroups: false }], { undo: [{ op: "move_bot", bot: "old", group: "tax" }] });
    did([{ op: "set_coordinator", group: "tax", bot: "old" }]);
    expect(lines(gina)).toEqual(['a deleted bot now coordinates "Fiscal".', "Took a deleted bot out of its group.", 'Moved a deleted bot to "Fiscal".']);
    expect(lines({ ...gina, manages: [] })).toEqual([]);
    expect(lines({ ...gina, manages: ["pay"] })).toEqual([]);
  });

  it("tells nothing of another group, nor what only the author reads of a deleted bot, to who answers for a group", () => {
    gone = new Set(["bot:old"]);
    did([{ op: "move_bot", bot: "old", group: "pay", subgroups: false }], { undo: [{ op: "move_bot", bot: "old", group: "tax" }] });
    did([{ op: "set_coordinator", group: "pay", bot: "old" }]);
    did([{ op: "set_bot_app", bot: "old", app: "mail", blocked: true }]);
    did([{ op: "pause", node: "bot:old", paused: true }]);
    expect(lines(gina)).toEqual([]);
  });

  it("keeps a deleted bot's place only where it moves or coordinates: not in a release or in a link", () => {
    gone = new Set(["bot:old"]);
    did([{ op: "release_resource", family: "mcp", name: "notas", node: "bot:old" }]);
    did([{ op: "create_agent_link", link: "l1", from: { kind: "group", id: "tax" }, to: { kind: "bot", id: "old" } }]);
    expect(lines({ ...gina, may: ["connectors.manage", "bots.manage"], links: { l1: "ended" as const } })).toEqual([]);
  });

  it("keeps no place for a group that is gone, to who answered for where the bot came from", () => {
    gone = new Set(["unit:pay"]);
    did([{ op: "move_bot", bot: "desk", group: "pay", subgroups: false }], { undo: [{ op: "move_bot", bot: "desk", group: "tax" }] });
    expect(lines(gina)).toEqual([]);
  });

  it("offers no undo of a line that names a deleted bot: it could only refuse", () => {
    gone = new Set(["bot:old"]);
    did([{ op: "move_bot", bot: "old", group: "tax", subgroups: false }]);
    for (const who of [gina, boss]) expect(read(who).rows[0]).toMatchObject({ undoable: false });
  });

  // Some of them still undo (studio-history.e2e.test.ts): only a deleted bot takes the button away.
  it("keeps the undo of a line that names a group that is gone", () => {
    gone = new Set(["unit:pay"]);
    did([{ op: "activate_unit", group: "pay" }]);
    // An archived group is on no screen.
    expect(read({ ...boss, sees: ["unit:tax"] }).rows[0]).toMatchObject({ lines: ["Activated the group an archived group."], undoable: true });
  });

  it("offers no undo of a release taken back from a group archived since: it could only refuse", () => {
    gone = new Set(["unit:pay"]);
    did([{ op: "withdraw_resource", family: "mcp", name: "notas", node: "unit:pay" }]);
    expect(read({ ...boss, sees: ["unit:tax"] }).rows[0]).toMatchObject({ lines: ["Withdrew notas from an archived group."], undoable: false });
  });

  it("hides who did and undid it from who does not see them", () => {
    const id = did([{ op: "activate_unit", group: "tax" }]);
    changes.undone(id, "boss");
    expect(read(gina).rows[0]).toMatchObject({ by: null, undone: { by: null }, undoable: false });
    expect(read(boss).rows[0]).toMatchObject({ by: "Bia", undone: { by: "Bia" } });
  });

  it("offers no undo for what has none", () => {
    did([{ op: "set_group_context", group: "tax" }], { undo: null });
    expect(read(boss).rows[0]).toMatchObject({ undoable: false, lines: ['Changed the context of "Fiscal".'] });
  });

  it("filters by a node, and answers nothing for one the person does not see", () => {
    did([{ op: "activate_unit", group: "tax" }]);
    did([{ op: "activate_unit", group: "pay" }]);
    expect(read(boss, { node: "unit:tax" }).rows.map((row) => row.lines)).toEqual([['Activated the group "Fiscal".']]);
    expect(read(gina, { node: "unit:pay" })).toEqual({ rows: [] });
  });

  it("pages over what the person sees, steady when a change is made in between", () => {
    for (let at = 0; at < PAGE + 2; at += 1) {
      did([{ op: "activate_unit", group: "tax" }]);
      did([{ op: "activate_unit", group: "pay" }]);
    }
    const first = read(gina);
    expect(first.rows).toHaveLength(PAGE);
    did([{ op: "activate_unit", group: "tax" }]);
    const rest = read(gina, { before: first.next });
    expect(rest.rows).toHaveLength(2);
    expect(rest.next).toBeUndefined();
    expect(new Set([...first.rows, ...rest.rows].map((row) => row.id)).size).toBe(PAGE + 2);
  });

  it("tells a group of a messenger that was forgotten to who did it, naming nothing", () => {
    did([{ op: "forget_messenger_group", group: "g1" }]);
    expect(lines(boss)).toEqual(["Deleted what was kept of a group of a channel."]);
    expect(lines({ ...boss, id: "ze" })).toEqual([]);
  });

  it("leaves out an operation it can not tell", () => {
    did([{ op: "something_new", bot: "till" }]);
    expect(read(boss)).toEqual({ rows: [] });
  });

  it("can tell every operation a family declares", () => {
    expect(Object.keys(BOT_TOOLS).map((key) => key.split("/")[1]!).filter((op) => !DESCRIBED.has(op))).toEqual([]);
  });
});
