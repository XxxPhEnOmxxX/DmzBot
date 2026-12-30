import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { Permission } from "../shared/identity/permissions.ts";
import { copiedRecord, COPY_TREATMENT, type Copier } from "./bot-copy.ts";
import { BOT_SAFETY_FIELDS } from "./bot-safety-digest.ts";
import type { BotRecord } from "./store.ts";

const ANA = `p_${"a".repeat(22)}`, BIA = `p_${"b".repeat(22)}`, CAIO = `p_${"c".repeat(22)}`;
const source = (fields: Partial<BotRecord> = {}): BotRecord => ({
  id: "origem", threadId: "t", name: "Origem", title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "claude", model: "m" }, resumeCursors: {}, createdAt: 1, createdBy: ANA, ...fields,
} as BotRecord);
const copier = (permissions: Permission[] | "all", fields: Partial<Copier> = {}): Copier => ({
  person: BIA, may: (one) => permissions === "all" || permissions.includes(one), active: (key) => key !== CAIO, browserProfile: (id) => id === "vendas", ...fields,
});

describe("how a copy treats each field of a bot", () => {
  it("says it for every field that decides what a bot may do", () => {
    // The type makes it so for every field of the record; this one also fails without a typecheck.
    for (const field of BOT_SAFETY_FIELDS) expect(COPY_TREATMENT, field).toHaveProperty(field);
  });

  it("takes every field marked the same or by trust from the source, absent ones included", () => {
    const { record } = copiedRecord(source(), copier("all"));
    for (const [field, how] of Object.entries(COPY_TREATMENT)) if (how === "same" || how === "trust") expect(record, field).toHaveProperty(field);
    for (const [field, how] of Object.entries(COPY_TREATMENT)) if (how === "left" || how === "new") expect(record, field).not.toHaveProperty(field);
  });
});

it("a copy is connected to what its source is, and to nothing when the source is not", () => {
  const listed = source({ connections: ["web"] }), { record } = copiedRecord(listed, copier("all"));
  expect(record.connections).toEqual(["web"]);
  expect(record.connections).not.toBe(listed.connections);
  expect(copiedRecord(source(), copier("all")).record.connections).toBeUndefined();
});

it("a copy is given the source's computer by who may trust a bot with one, and by anyone else all but that", () => {
  const listed = source({ connections: ["web", "browser", "computer"] });
  expect(copiedRecord(listed, copier(["bots.manage", "bots.trust"]))).toMatchObject({ record: { connections: ["web", "browser", "computer"] }, closed: [] });
  const { record, closed } = copiedRecord(listed, copier(["bots.manage"]));
  expect(record.connections).toEqual(["web", "browser"]);
  expect(closed).toEqual(["computer"]);
  expect(copiedRecord({ ...listed, computer: "cloud" }, copier(["bots.manage"])).closed, "said once").toEqual(["computer"]);
  expect(copiedRecord(source({ connections: ["web"] }), copier(["bots.manage"])).closed).toEqual([]);
});

describe("the approval level of a copy", () => {
  const level = (fields: Partial<BotRecord>, who = copier("all")) => {
    const { record, closed } = copiedRecord(source(fields), who);
    return [record.approvalMode, record.autoApprove, closed];
  };
  it("stays at the server's default when the source has none of its own", () => expect(level({})).toEqual([undefined, undefined, []]));
  it("reads the older Auto switch", () => expect(level({ autoApprove: true })).toEqual(["auto", true, []]));
  it("is Ask for Custom, which no bot is made with, whoever copies", () => expect(level({ approvalMode: "custom" })).toEqual(["ask", false, ["approvalMode"]]));
  it("is Ask while the source's own rise is unconfirmed", () => expect(level({ approvalMode: "full", approvalGrant: { requestId: "r", mode: "full", phase: "prepared" } })).toEqual(["ask", false, []]));
  it("is Ask for a value nobody knows", () => expect(level({ approvalMode: "livre" as never })).toEqual(["ask", false, []]));
});

describe("where a copy works, for who may not say it", () => {
  const where = (fields: Partial<BotRecord>) => { const { record, closed } = copiedRecord(source(fields), copier(["bots.manage"])); return [record.computer, closed]; };
  it("stays automatic when the source chose nothing", () => expect(where({})).toEqual([undefined, []]));
  it("stays off when the source is off", () => expect(where({ computer: "off" })).toEqual(["off", []]));
  it("is nowhere when automatic rests on a server the copy is not given", () => expect(where({ cloudBackend: "vps", vpsAlias: "caixa" })).toEqual(["off", ["computer"]]));
});

describe("the rest that is decided one by one", () => {
  it("leaves out a working folder that is gone, and says that and nothing of the permission", () => {
    const folder = join(tmpdir(), "dmz-copy-pasta-que-nao-existe");
    const { record, closed } = copiedRecord(source({ cwd: folder }), copier("all"));
    expect([record.cwd, closed]).toEqual([undefined, ["folderGone"]]);
  });
  it("keeps the Live service only for who manages the providers", () => {
    const live = source({ liveOverride: { provider: "openai" } as never });
    expect(copiedRecord(live, copier(["bots.manage", "bots.trust"]))).toMatchObject({ closed: ["liveOverride"] });
    expect(copiedRecord(live, copier("all")).record.liveOverride).toEqual({ provider: "openai" });
  });
  it("keeps a browser profile that is still there", () => {
    expect(copiedRecord(source({ browserProfile: "vendas" }), copier("all")).record.browserProfile).toBe("vendas");
    expect(copiedRecord(source({ browserProfile: "apagado" }), copier("all")).record).not.toHaveProperty("browserProfile");
  });
  it("is shared with who the source is, its owner to chat with, and with nobody whose account is off", () => {
    const shared = source({ access: { everyone: "none", people: { [CAIO]: "edit", [BIA]: "view" } }, visibility: { people: [ANA, BIA, CAIO] } });
    expect(copiedRecord(shared, copier("all")).record).toMatchObject({ access: { everyone: "none", people: { [ANA]: "chat" } }, visibility: { people: [BIA, ANA] } });
    expect(copiedRecord(shared, copier("all")).record.access!.people).not.toHaveProperty(CAIO);
  });
  it("shares nothing with the source it was taken from", () => {
    const from = source({ connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["ca_1"] } } });
    copiedRecord(from, copier("all")).record.connectorScopes!.accounts!.gmail!.push("ca_2");
    expect(from.connectorScopes!.accounts!.gmail).toEqual(["ca_1"]);
  });
});

it("a copy keeps the built-in skills its source was connected to, whoever copies", () => {
  expect(copiedRecord(source({ connections: ["dmzbot-docs", "social-posts"] }), copier(["bots.manage"])).record.connections).toEqual(["dmzbot-docs", "social-posts"]);
});
