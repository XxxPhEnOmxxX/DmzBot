import { afterEach, describe, expect, it } from "vitest";
import { PAGE_IDS } from "@/components/bot-panel/panel-link";
import { setLocale } from "@/lib/i18n";
import { OLD_BOT_SECTIONS } from "@/testing/old-bot-sections";
import { findSettings, type Asker } from "./find-setting";
import { configTarget } from "./targets";

const OWNER: Asker = { edits: true, setsUp: true, talks: true, advanced: true, shared: true, operators: true, can: () => true, apps: [] };
const found = (text: string, over: Partial<Asker> = {}) => findSettings(text, { ...OWNER, ...over }).map(({ id }) => id);

afterEach(() => { setLocale("en"); });

describe("finding a setting of a bot", () => {
  it("leads to the field, by its name in the person's language, without accents", () => {
    setLocale("pt-br");
    expect(findSettings("voz", OWNER)[0]).toMatchObject({ id: "voice", target: { open: "card", row: "voice" } });
    expect(found("memoria")[0]).toBe("memory");
    expect(found("instruções")[0]).toBe("instructions");
    expect(found("rotinas")[0]).toBe("routines");
  });

  it("still finds something by every word the old search knew", () => {
    for (const { id, keywords } of OLD_BOT_SECTIONS) for (const word of keywords) expect(found(word), `${id}: ${word}`).not.toEqual([]);
  });

  it.each([["soul.md", "instructions"], ["composio", "apps"], ["api key", "vault"], ["senha", "vault"], ["cron", "routines"], ["effort", "effort"], ["rollback", "history"], ["billing", "usage"], ["workspace", "folder"]])("finds by %s the setting %s", (word, id) => {
    expect(found(word)).toContain(id);
  });

  it("leads to the person's own notes, for who has the node of the memory", () => {
    const mine = { id: "my-notes", target: { open: "memory", row: "mine", modal: "mine" } };
    expect(findSettings("about me", { ...OWNER, setsUp: false })).toContainEqual(expect.objectContaining(mine));
    expect(findSettings("memory", { ...OWNER, setsUp: false, withheld: true })).toEqual([expect.objectContaining({ id: "my-notes", target: { open: "memory", row: "mine" } })]);
  });

  it("does not offer those notes with the bot's memory off, where the node has none", () => {
    expect(findSettings("about me", { ...OWNER, memoryOff: true })).not.toContainEqual(expect.objectContaining({ id: "my-notes" }));
    expect(findSettings("memory", { ...OWNER, memoryOff: true })).toContainEqual(expect.objectContaining({ id: "memory" }));
  });

  it("puts what is called that before what only has to do with it", () => {
    expect(found("model")[0]).toBe("model");
    expect(found("browser")[0]).toBe("browser");
  });

  it("finds an app by its name, in the node that holds it", () => {
    const apps = [{ slug: "github", label: "GitHub" }];
    expect(findSettings("github", { ...OWNER, apps })).toEqual([{ id: "app:github", label: "GitHub", target: { open: "tools", row: "github" } }]);
    expect(found("github")).toEqual([]);
  });

  it("does not offer what this person is not shown", () => {
    const viewer = { edits: false, setsUp: false, talks: false, can: () => false };
    for (const [text, id] of [["instructions", "instructions"], ["memory", "memory"], ["skills", "skills"], ["history", "history"], ["folder", "folder"], ["threads", "threads"], ["allowlist", "commands"]] as const) {
      expect(found(text), id).toContain(id);
      expect(found(text, viewer), id).not.toContain(id);
    }
    expect(found("model", viewer)).toContain("model");
    expect(found("tokens", { advanced: false })).not.toContain("usage");
    expect(findSettings("github", { ...OWNER, ...viewer, apps: [{ slug: "github", label: "GitHub" }] })).toEqual([]);
  });

  it("keeps to the card where what the bot has is not shown to this person, with the folder it says there", () => {
    const apps = [{ slug: "github", label: "GitHub" }], who = { ...OWNER, apps, withheld: true };
    for (const text of ["routines", "memory", "skills", "mcp", "tools", "connect", "links", "github"]) {
      // Their own notes are theirs, not what the bot has.
      for (const { id, target } of findSettings(text, who)) expect(target.open, text).toBe(id === "my-notes" ? "memory" : "card");
    }
    expect(found("routines", { withheld: true })).not.toContain("routines");
    expect(findSettings("folder", who)).toEqual([expect.objectContaining({ id: "folder", target: { open: "card", row: "folder" } })]);
  });

  it("says nothing for an empty text", () => {
    expect(found("  ")).toEqual([]);
  });

  it("leads where the links lead: no setting of its own place", () => {
    const places = new Set([...OLD_BOT_SECTIONS.map(({ id }) => configTarget(id)), ...PAGE_IDS.map((page) => configTarget("overview", { page }))].map((target) => `${target.open}/${target.row ?? ""}/${target.modal ?? ""}`));
    const all = new Set([...OLD_BOT_SECTIONS.flatMap(({ keywords }) => keywords), "threads", "group"].flatMap((word) => findSettings(word, OWNER)).map(({ target }) => `${target.open}/${target.row ?? ""}/${target.modal ?? ""}`));
    // The card itself and what is only missing are no setting.
    for (const place of places) if (!["card//", "card/missing/"].includes(place)) expect([...all], place).toContain(place);
  });
});
