import "../server-line-packs.ts";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import type { AuditEntry } from "../identity/audit.ts";
import { openMessengers } from "../messengers/db.ts";
import { MESSENGERS_RESTORED_FILE } from "../messengers/restored.ts";
import { testLink } from "../messengers/testing/link.ts";
import { personKeyOf } from "../person-key.ts";
import { BEN, CLEO, teamInbox } from "../testing/team-inbox-fixture.ts";
import { createMessengerStarts } from "./messenger-starts.ts";

const ends: (() => void)[] = [];
afterEach(() => { for (const end of ends.splice(0).reverse()) end(); });

const LINK = testLink({ id: "l1" }), OWN = testLink({ id: "l2", to: { own: true } });
function fixture() {
  const f = teamInbox({ server: true }), dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-starts-")), store = openMessengers(dataDir), audit: AuditEntry[] = [];
  ends.push(f.close, () => { store.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const can = { audit: true }, resumed = vi.fn();
  const starts = createMessengerStarts({
    dataDir, store, inbox: () => f.team.inbox, language: (person) => (person === personKeyOf(CLEO.email) ? "pt-br" : "en"), botName: () => "Orders", idOf: (key) => (key === "p_ana" ? "ana" : null), resumed,
    channels: { channel: () => ({ id: "c", name: "Sales +55 11 98765-4321" }), toTell: () => [BEN.email, CLEO.email], administers: (id) => id === "boss" },
    recordAudit: (entry) => { if (!can.audit) throw new Error("no audit"); audit.push(entry); },
  });
  const told = (who: { email: string }) => (f.team.inbox.view(personKeyOf(who.email))?.rows ?? []).map(({ tab, text }) => ({ tab, text }));
  return { ...f, dataDir, store, audit, can, starts, told, resumed };
}
const AT = { channel: "Sales …", channelId: "c", bot: "Orders", botId: "orders" };

it("writes down who had it started and how, and what became of it, with no phone and nobody's name", () => {
  const { starts: { record }, audit } = fixture(), one = { event: "started", channel: "c", bot: "orders", start: "s1", contact: "k1", fresh: true } as const;
  record({ ...one, origin: { way: "order", person: "p_ana" } });
  record({ ...one, origin: { way: "automation", person: "p_ana", automation: "r1" } });
  record({ ...one, origin: { way: "own", demand: "d1" } });
  record({ event: "settled", channel: "c", bot: "orders", start: "s1", state: "failed", why: "hours" });
  record({ event: "stopped", channel: "c", bot: "orders", link: "l1" });
  const started = { ...AT, start: "s1", contact: "k1", fresh: true };
  expect(audit).toEqual([
    { actor: "ana", event: "agents.messenger-started", details: { ...started, way: "order" } },
    { actor: "ana", event: "agents.messenger-started", details: { ...started, way: "automation", source: "r1" } },
    { actor: "system", event: "agents.messenger-started", details: { ...started, way: "own", source: "d1" } },
    { actor: "system", event: "agents.messenger-start-settled", details: { ...AT, start: "s1", result: "failed", why: "hours" } },
    { actor: "system", event: "agents.messenger-starts-stopped", details: { ...AT, link: "l1" } },
  ]);
});

it("tells who has to look, once for each stop and in their language, and ends the notice when the link goes on", () => {
  const f = fixture(), { starts } = f;
  starts.limits.hold("l1");
  starts.stopped(LINK); starts.stopped(LINK);
  expect(f.told(BEN)).toEqual([{ tab: "info", text: expect.stringMatching(/same text.*five people/) }]);
  expect(f.told(CLEO)).toEqual([{ tab: "info", text: expect.stringMatching(/mesmo texto.*cinco pessoas/) }]);
  starts.letLink("boss", LINK);
  expect(starts.limits.held("l1")).toBeNull();
  expect(f.told(BEN)[0]!.tab).toBe("done");
  expect(f.audit).toEqual([{ actor: "boss", event: "agents.messenger-starts-resumed", details: { ...AT, link: "l1" } }]);
  expect(f.resumed).toHaveBeenCalledWith("c");
  starts.stopped(LINK);
  expect(f.told(BEN)).toHaveLength(2);
  starts.stopped(OWN);
  expect(f.told(BEN)).toHaveLength(3);
});

it("lets nothing go on that could not be written down", () => {
  const { starts, can, dataDir } = fixture(), mark = join(dataDir, MESSENGERS_RESTORED_FILE);
  starts.limits.hold("l1");
  writeFileSync(mark, "");
  can.audit = false;
  expect(() => starts.letLink("boss", LINK)).toThrow("no audit");
  expect(() => starts.letAll("boss")).toThrow("no audit");
  expect([starts.limits.held("l1"), starts.heldAfterRestore()]).toEqual(["same-text", true]);
});

it("holds what bots start by themselves after a backup until an administrator of channels lets it", () => {
  const { starts, dataDir, audit, resumed } = fixture(), mark = join(dataDir, MESSENGERS_RESTORED_FILE);
  const may = () => starts.limits.mayStart({ contact: null, outside: false, link: "l1", matter: null, way: "own", again: false, perDay: 1 }, Date.now()).go;
  expect(may()).toBe(true);
  writeFileSync(mark, "");
  expect(may()).toBe(false);
  starts.letAll("lia");
  expect([may(), audit]).toEqual([false, []]);
  expect(resumed).not.toHaveBeenCalled();
  starts.letAll("boss");
  expect([may(), existsSync(mark), audit]).toEqual([true, false, [{ actor: "boss", event: "agents.messenger-starts-released" }]]);
  expect(resumed).toHaveBeenCalledWith(null);
});
