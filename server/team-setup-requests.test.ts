import { describe, expect, it, vi, afterAll, beforeAll } from "vitest";
import { configureUnitAccess } from "./unit-access.ts";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TeamSetupError, TeamSetupRequestService } from "./team-setup-requests.ts";
import { botFolder } from "./bot-folder.ts";
import { flushProfileHistory, readHistory } from "./profile-versions.ts";
import { hasAuthority } from "./peer-roster.ts";
import type { BotRecord, OptionCardData } from "./store.ts";
import type { TeamSetupRequest, TeamSetupResult } from "../shared/team-setup.ts";
import type { DirectApply } from "./direct-apply.ts";

function harness(caps?: Record<string, { driverKind: string; agentsMcp: boolean }>, newBotApproval?: () => "ask" | "auto" | "full" | undefined, appsByGrant?: () => boolean, born?: (...asked: unknown[]) => unknown, released?: (name: string) => boolean, told: () => boolean = () => true) {
  const bots: BotRecord[] = [];
  const messages: Array<{ id: string; role?: string; card?: OptionCardData }> = [];
  const bot = (id: string, overrides: Partial<BotRecord> = {}) => {
    const value: BotRecord = { id, threadId: `${id}-thread`, name: id, title: "", description: "", soul: "",
      notifications: true, color: "blue", unread: false, createdAt: 1, resumeCursors: {}, modelSelection: { instanceId: "claude", model: "sonnet" },
      ...overrides };
    bots.push(value); return value;
  };
  const chief = bot("Clive", { defaultBot: {} });
  const peer = bot("Ada");
  const apply = vi.fn((request: TeamSetupRequest, _approval?: string): TeamSetupResult => {
    const result: TeamSetupResult = { state: "applied", newTeams: request.newTeams, bots: request.operations.map((op) => {
      const target = bots.find((item) => item.id === op.botId) ?? bot(op.botId);
      Object.assign(target, op.fields);
      return { id: target.id, name: target.name, action: op.action === "create" ? "created" : "updated" };
    }) };
    chief.lastTeamSetupReceipt = { requestId: request.requestId, result }; return result;
  });
  const store = { bots, bot: (id: string) => bots.find((item) => item.id === id), messagesFor: () => messages,
    appendMessage: (_thread: string, input: { card: OptionCardData }) => { const message = { id: `message-${messages.length}`, card: input.card }; messages.push(message); return message; },
    patchMessage: (_thread: string, id: string, patch: { card: OptionCardData }) => { const message = messages.find((item) => item.id === id); if (!message) return null; Object.assign(message, patch); return message; },
    applyTeamSetup: apply,
    patchBot: (id: string, patch: Partial<BotRecord>) => Object.assign(bots.find((item) => item.id === id)!, patch),
  };
  let sourceExists = true;
  const missed = vi.fn();
  const groupRefusal = vi.fn((_group: unknown): string | null => null);
  const placed = vi.fn();
  const deletionRefusal = vi.fn((_id: string): string | null => null);
  const deleteBot = vi.fn(async (id: string, revalidate: () => void, request?: TeamSetupRequest) => {
    revalidate();
    const refusal = deletionRefusal(id);
    if (refusal) throw new TeamSetupError(refusal, 409);
    const target = bots.find((item) => item.id === id)!;
    if (request) chief.lastTeamSetupReceipt = { requestId: request.requestId, result: { state: "applied", bots: [{ id, name: target.name, action: "deleted" }], newTeams: [] } };
    bots.splice(bots.indexOf(target), 1);
  });
  // null: a Cloud turn its owner did not drive, the one place the owner still confirms team setup on a card.
  const autoApply = vi.fn((): DirectApply | null => null);
  const targetBusy = vi.fn((id: string, _sourceThreadId?: string) => Boolean(store.bot(id)?.busy));
  const validateChange = vi.fn();
  const canPersist = vi.fn((): { ok: true } | { ok: false; status: number; error: string } => ({ ok: true }));
  const service = new TeamSetupRequestService({ store, maxBots: 100,
    hasAuthority,
    canPersist, groupRefusal, groupPlaced: placed, ownsThread: () => sourceExists, targetBusy, deleteBot, deletionRefusal, autoApply, validateChange,
    mcpServerProblem: (name, botId) => {
      const servers: Record<string, { bot?: string }> = { hindsight: {}, linear: {}, "clive-notes": { bot: "Clive" },
        ...Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`server${i}`, {}])) };
      if (!servers[name]) return "no such server";
      return !servers[name].bot || servers[name].bot === botId ? null : "that server belongs to another bot";
    },
    ...(released ? { mcpServerReleased: released, reach: { asked: () => null, answered: () => null, recorded: () => {}, told } as never } : {}),
    validateModel: (selection, current) => {
      if (!({ claude: ["sonnet", "opus"], codex: ["gpt-fixture"] }[selection.instanceId]?.includes(selection.model))) return "Model is not in the current catalog";
      return current?.approvalMode === "full" && selection.instanceId !== current.modelSelection.instanceId ? "Existing permissions are incompatible" : null;
    },
    ...(caps ? { driverCapabilities: (instanceId: string) => caps[instanceId] } : {}), ...(newBotApproval ? { newBotApproval } : {}), ...(appsByGrant ? { appsByGrant } : {}), ...(born ? { born: born as never, missed } : {}),
    botModel: (id) => ["ops", "personal"].includes(id) ? { kind: id === "personal" ? "personal" : "ready" } : undefined,
  });
  const propose = (operations: unknown[]) => service.propose({ botId: chief.id, threadId: chief.threadId, plan: { reason: "Requested specialist setup", operations } });
  const submit = (operations: unknown[]) => service.submit({ botId: chief.id, threadId: chief.threadId, plan: { reason: "Requested specialist setup", operations } });
  const resolve = (requestId: string, behavior = "allow") => service.resolve({ botId: chief.id, threadId: chief.threadId, requestId, behavior });
  return { missed, service, store, chief, peer, bot, propose, submit, resolve, apply, deleteBot, deletionRefusal, messages, groupRefusal, placed, autoApply, targetBusy, validateChange, canPersist, removeSource: () => { sourceExists = false; } };
}
const specialist = (key: string, modelSelection = { instanceId: "claude", model: "sonnet" }) => ({ action: "create", key,
  fields: { name: key, title: "Specialist", soul: "Finish the assigned work.", modelSelection } });

describe("a server not released to the bot", () => {
  const give = (botId: string, mcpServers: string[]) => [{ action: "update", botId, fields: { mcpServers } }];
  /** What is kept, which people who may not read the list are sent. */
  const kept = (h: ReturnType<typeof harness>) => JSON.stringify([h.messages, h.chief.lastTeamSetupReceipt]);

  it("is not written when the release is withdrawn between the card and the yes, and the result says of which bot", async () => {
    const out = new Set<string>();
    const h = harness(undefined, undefined, undefined, undefined, (name) => !out.has(name));
    const request = h.propose(give("Ada", ["linear"]));
    out.add("linear");
    const resolved = await h.resolve(request.requestId);
    expect(h.peer.mcpServers).toEqual([]);
    expect(resolved?.result).toMatchObject({ state: "applied", serversLeftOut: ["Ada"] });
  });

  it("leaves what the bot's list already had", async () => {
    const h = harness(undefined, undefined, undefined, undefined, () => false);
    h.peer.mcpServers = ["hindsight"];
    const request = h.propose(give("Ada", ["hindsight", "linear"]));
    await h.resolve(request.requestId);
    expect(h.peer.mcpServers).toEqual(["hindsight"]);
  });

  it("is named to the bot alone, on a card and applying at once, and kept nowhere", async () => {
    const h = harness(undefined, undefined, undefined, undefined, (name) => name !== "linear");
    const left = [{ botId: "Ada", mcpServers: ["linear"] }];
    const waiting = await h.submit(give("Ada", ["hindsight", "linear"]));
    expect(waiting).toMatchObject({ state: "pending", notReleased: left });
    await h.resolve(waiting.requestId);
    h.autoApply.mockReturnValue("level");
    expect(await h.submit(give("Ada", ["linear"]))).toMatchObject({ state: "applied", notReleased: left, result: { serversLeftOut: ["Ada"] } });
    expect(kept(h)).not.toContain("linear");
  });
});

it("says to the bot only that something was left out, where somebody else reading may not read the list", async () => {
  const h = harness(undefined, undefined, undefined, undefined, (name) => name !== "linear", () => false);
  const waiting = await h.submit([{ action: "update", botId: "Ada", fields: { mcpServers: ["linear"] } }]);
  expect(waiting.notReleased).toEqual([{ botId: "Ada" }]);
});

describe("reviewed Chief team setup", () => {
  it("refuses a bot name twice in one group, not across groups, whatever the section", () => {
    const h = harness();
    h.bot("Rex", {});
    expect(() => h.propose([specialist("Rex")])).toThrow(/@Rex already exists in that group/);
    h.bot("Mira", { unitId: "u9" });
    expect(() => h.propose([specialist("Mira")])).not.toThrow();
  });

  it("applies a reviewed setup with the saved New bot level for the bots it creates", async () => {
    const h = harness(undefined, () => "auto");
    const request = h.propose([specialist("Analyst")]);
    expect((await h.resolve(request.requestId))?.result.state).toBe("applied");
    expect(h.apply).toHaveBeenCalledWith(expect.objectContaining({ requestId: request.requestId }), "auto");
  });

  it("warns what an engine switch gains and loses beyond the label", () => {
    const h = harness({
      claude: { driverKind: "claudeAgent", agentsMcp: true },
      codex: { driverKind: "codex", agentsMcp: false },
    });
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: { modelSelection: { instanceId: "codex", model: "gpt-fixture" } } }]);
    expect(card.detail).toContain("Default AI and model");
    expect(card.detail).toContain("Loses peer coordination and every team tool");
    expect(card.detail).toContain("coordinate_bots");
    expect(card.detail).toContain("Loses approval levels: edits.");
    expect(card.detail).toContain("Gains approval levels: custom.");
  });
  it("renders nothing extra for a model-only change on the same engine", () => {
    const h = harness({ claude: { driverKind: "claudeAgent", agentsMcp: true } });
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: { modelSelection: { instanceId: "claude", model: "opus" } } }]);
    expect(card.detail).toContain("Default AI and model");
    expect(card.detail).not.toContain("peer coordination");
    expect(card.detail).not.toContain("approval levels");
  });
  it("shows what stays owner-owned after creation on create cards, and keeps update cards lean", () => {
    const h = harness();
    const create = h.propose([specialist("Mira")]);
    expect(create.detail).toContain("New bots stay owner-owned after creation: the apps granted to them or to everyone, the workspace's default access level, a private workspace by default, avatar untouched.");
    expect(create.detail).toContain("Existing execution permissions are unchanged.");
    const update = h.propose([{ action: "update", botId: h.peer.id, fields: { title: "Research lead" } }]);
    expect(update.detail).not.toContain("owner-owned");
    expect(update.detail).toContain("Existing execution permissions are unchanged.");
  });
  it("stops promising the lead's apps once connections take effect", () => {
    const h = harness(undefined, undefined, () => true);
    const create = h.propose([specialist("Mira")]);
    expect(create.detail).not.toContain("same connected apps");
    expect(create.detail).toContain("New bots stay owner-owned after creation: the apps granted to them or to everyone, the workspace's default access level, a private workspace by default, avatar untouched.");
  });
  it("gives a new bot only the connections it is born with, and says what is missing", async () => {
    const born = vi.fn(() => ({ connected: ["pages"], missing: [{ item: "browser", because: "browser", who: "manages-bot" }] }));
    const h = harness(undefined, undefined, undefined, born);
    const mira = specialist("Mira");
    const request = h.propose([{ ...mira, fields: { ...mira.fields, connections: ["browser", "pages"] } }]);
    expect(born, "decided when the setup applies, not when it is proposed").not.toHaveBeenCalled();
    const { result } = (await h.resolve(request.requestId))!;
    const [creator, thread, asked, draft] = born.mock.calls[0]! as unknown as [string, string, string[], BotRecord];
    expect([creator, thread, asked, draft.name]).toEqual([h.chief.id, h.chief.threadId, ["browser", "pages"], "Mira"]);
    expect(h.apply.mock.calls[0]![0].operations[0]!.fields.connections).toEqual(["pages"]);
    expect(result.bots[0]!.missing).toEqual([{ item: "browser", because: "browser", who: "manages-bot" }]);
    expect(h.missed).toHaveBeenCalledWith(result.bots[0]!.id, ["browser"], undefined);
  });
  it("hands the bot model to the birth and to what is missing, never to the bot, and takes no other one", async () => {
    const born = vi.fn(() => ({ connected: [], missing: [{ item: "app:notion", because: "resource", who: "connectors.manage" }] }));
    const h = harness(undefined, undefined, undefined, born);
    const mira = specialist("Mira"), from = (model: string) => [{ ...mira, fields: { ...mira.fields, model } }];
    expect(() => h.propose(from("personal"))).toThrow(/bot model/);
    expect(() => h.propose(from("nobody"))).toThrow(/bot model/);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { model: "ops" } }])).toThrow(/bot model/);
    const request = h.propose(from("ops"));
    expect(request.detail).toContain('Bot model: "ops"');
    const { result } = (await h.resolve(request.requestId))!;
    expect((born.mock.calls[0]! as unknown[])[4]).toBe("ops");
    expect(h.apply.mock.calls[0]![0].operations[0]!.fields).not.toHaveProperty("model");
    expect(h.missed).toHaveBeenCalledWith(result.bots[0]!.id, ["app:notion"], "ops");
  });
  it("gives a new bot no connection nobody decided on, and takes none for an existing bot", async () => {
    const h = harness();
    const mira = specialist("Mira");
    const request = h.propose([{ ...mira, fields: { ...mira.fields, connections: ["browser"] } }]);
    await h.resolve(request.requestId);
    expect(h.apply.mock.calls[0]![0].operations[0]!.fields.connections ?? []).toEqual([]);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { connections: ["browser"] } }])).toThrow(/connect_bot/);
    expect(() => h.propose([{ ...mira, fields: { ...mira.fields, connections: ["everything"] } }])).toThrow(/connections.*expected one of "data"\|"pages"/);
  });
  it("accepts a working folder on create only, with the profile path's exact validation copy", () => {
    const h = harness();
    const mira = specialist("Mira");
    const folder = mkdtempSync(join(tmpdir(), "dmz-team-cwd-"));
    const withFolder = h.propose([{ ...mira, fields: { ...mira.fields, cwd: folder } }]);
    expect(withFolder.detail).toContain(`Working folder: "${folder}"`);
    expect(() => h.propose([{ ...mira, fields: { ...mira.fields, cwd: "relative/path" } }]))
      .toThrow("working folder must be an absolute path");
    expect(() => h.propose([{ ...mira, fields: { ...mira.fields, cwd: join(folder, "missing") } }]))
      .toThrow(`that folder doesn't exist: ${join(folder, "missing")}`);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { cwd: folder } }]))
      .toThrow("A working folder can only be chosen when creating a bot; propose_profile changes it later");
  });
  it("carries a model variant through the plan instead of dropping it", () => {
    const h = harness();
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: { modelSelection: { instanceId: "claude", model: "sonnet", variant: "stable" } } }]);
    expect(card.detail).toContain("Default AI and model:");
    expect(card.detail).toContain("claude/sonnet (no variant) → claude/sonnet (variant stable)");
  });
  it("coalesces each bot's fields into one review and applies once with a durable receipt", async () => {
    const h = harness();
    const request = h.propose([
      { action: "update", botId: h.peer.id, fields: { title: "Research lead" } },
      { action: "update", botId: h.peer.id, fields: { soul: "Verify sources.", modelSelection: { instanceId: "codex", model: "gpt-fixture" } } },
    ]);
    expect(h.messages).toHaveLength(1);
    expect(request.title).toBe("Apply setup for 1 bot?");
    expect(h.messages[0].card?.teamSetupRequest?.operations).toHaveLength(1);
    expect(request.detail).toContain("threads that never chose a model; a thread that chose one keeps it.");
    expect(h.peer.title).toBe("");
    expect((await h.resolve(request.requestId))?.result.state).toBe("applied");
    expect(h.peer).toMatchObject({ title: "Research lead", soul: "Verify sources.", modelSelection: { instanceId: "codex", model: "gpt-fixture" } });
    expect((await h.resolve(request.requestId))?.duplicate).toBe(true);
    expect(h.apply).toHaveBeenCalledTimes(1);
  });
  it("reviews several new bots with multiple providers in one card", async () => {
    const h = harness();
    const request = h.propose([specialist("Mira"), specialist("Patch", { instanceId: "codex", model: "gpt-fixture" }), specialist("Quill")]);
    expect(request.detail).not.toMatch(/department/i);
    expect(h.store.bots).toHaveLength(2);
    expect((await h.resolve(request.requestId))?.result.bots).toHaveLength(3);
  });
  it("denial leaves all bots and scopes unchanged and closes the card", async () => {
    const h = harness(); const before = structuredClone(h.store.bots);
    const request = h.propose([specialist("Mira")]);
    expect((await h.resolve(request.requestId, "deny"))?.result.state).toBe("denied");
    expect(h.store.bots).toEqual(before); expect(h.apply).not.toHaveBeenCalled();
    expect((await h.resolve(request.requestId))?.result.state).toBe("denied");
  });
  it.each(["approvalMode", "autoApprove", "managedSections", "peers", "composio", "cwd"])("rejects injected %s with no card", (field) => {
    const h = harness();
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { [field]: true } }])).toThrow();
    expect(h.messages).toHaveLength(0);
  });
  it("gives a bot more than 20 MCP servers, up to as many as the install holds", () => {
    const h = harness();
    const names = (count: number) => Array.from({ length: count }, (_, i) => `server${i}`);
    expect(h.propose([{ action: "update", botId: h.peer.id, fields: { mcpServers: names(30) } }]).requestId).toBeTruthy();
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { mcpServers: names(101) } }])).toThrow(/Select at most 100 MCP servers\./);
  });
  it("names where an unknown key is and what that level takes", () => {
    const h = harness();
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { engine: "gpt" } }]))
      .toThrow(/^operations\.0\.fields: Unrecognized key: "engine"\. It takes name, title, description, soul, soulAppend, cwd, modelSelection, mcpServers, connections, model\.$/);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { model: "gpt" } }])).toThrow(/the AI model goes in modelSelection/);
    expect(() => h.service.propose({ botId: h.chief.id, threadId: h.chief.threadId, plan: { reason: "Requested", operations: [{ action: "update", botId: h.peer.id, fields: { title: "Lead" } }], teams: [] } }))
      .toThrow(/^Unrecognized key: "teams"\. It takes reason, operations\.$/);
  });
  it("names where a wrong action or a missing fields object is, for a model shown a shortened schema", () => {
    const h = harness();
    expect(() => h.propose([{ kind: "move", botId: h.peer.id, team: "Engineering" }]))
      .toThrow(/^operations\.0\.action: .+\. It takes action, key \(create\) or botId \(update\), fields\.$/);
    expect(() => h.propose([{ action: "update", botId: h.peer.id }]))
      .toThrow(/^operations\.0\.fields: .+\. It takes name, title, description, soul, soulAppend, cwd, modelSelection, mcpServers, connections, model\.$/);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { modelSelection: { instanceId: "codex" } } }]))
      .toThrow(/^operations\.0\.fields\.modelSelection\.model: .+\. It takes instanceId, model, effort, variant\.$/);
    expect(() => h.service.propose({ botId: h.chief.id, threadId: h.chief.threadId, plan: { operations: [{ action: "update", botId: h.peer.id, fields: { title: "Lead" } }] } }))
      .toThrow(/^reason: .+\. It takes reason, operations\.$/);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { section: "Ops" } }])).toThrow(/Unrecognized key: "section"/);
  });
  it("rejects unknown models and duplicate names", () => {
    const h = harness();
    expect(() => h.propose([specialist("Mira", { instanceId: "codex", model: "made-up" })])).toThrow(/catalog/);
    expect(() => h.propose([specialist("Ada")])).toThrow(/already exists/);
    expect(h.apply).not.toHaveBeenCalled();
  });
  it.each(["target", "chief", "busy", "source"])("cancels a %s change while the review was open, without any batch mutation", async (change) => {
    const h = harness();
    const request = h.propose([{ action: "update", botId: h.peer.id, fields: { title: "Researcher" } }, specialist("Mira")]);
    if (change === "target") h.peer.title = "newer user edit";
    if (change === "chief") h.chief.defaultBot = undefined;
    if (change === "busy") h.peer.busy = true;
    if (change === "source") h.removeSource();
    const before = structuredClone(h.store.bots);
    expect((await h.resolve(request.requestId))?.result.state).toBe("cancelled");
    expect(h.store.bots).toEqual(before); expect(h.apply).not.toHaveBeenCalled();
    expect(h.messages[0].card?.expired).toBe(true);
    expect(h.messages[0].card?.options).toEqual([]);
    expect(h.messages[0].card?.answered).toBeUndefined();
    expect(h.messages[0].card?.held).toBeTruthy();
  });
  it("applies a one-field plan despite unrelated drift on the target and the Chief", async () => {
    const h = harness();
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: { modelSelection: { instanceId: "codex", model: "gpt-fixture" } } }]);
    h.peer.soul = "newer user edit";
    h.peer.description = "also newer";
    h.chief.title = "Renamed meanwhile";
    expect((await h.resolve(card.requestId))?.result.state).toBe("applied");
    expect(h.peer.modelSelection).toEqual({ instanceId: "codex", model: "gpt-fixture" });
    expect(h.peer.soul).toBe("newer user edit");
    expect(h.chief.title).toBe("Renamed meanwhile");
  });
  it("still cancels when a field the plan touches drifts, on the target and on the Chief", async () => {
    const h = harness();
    const target = h.propose([{ action: "update", botId: h.peer.id, fields: { modelSelection: { instanceId: "codex", model: "gpt-fixture" } } }]);
    h.peer.modelSelection = { instanceId: "claude", model: "opus" };
    expect((await h.resolve(target.requestId))?.result).toMatchObject({ state: "cancelled", error: "@Ada changed. This setup was cancelled; review a new proposal." });
    const chief = h.propose([{ action: "update", botId: h.chief.id, fields: { title: "Chief of Staff" } }]);
    h.chief.title = "Owner renamed the Chief";
    expect((await h.resolve(chief.requestId))?.result).toMatchObject({ state: "cancelled", error: "The lead's settings changed. This setup was cancelled; review a new proposal." });
    expect(h.apply).not.toHaveBeenCalled();
  });
  it("keeps a plan that never touches the Chief valid across the Chief's own drift", async () => {
    const h = harness();
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: { title: "Researcher" } }]);
    h.chief.soul = "Chief drifted elsewhere";
    h.chief.modelSelection = { instanceId: "codex", model: "gpt-fixture" };
    expect((await h.resolve(card.requestId))?.result.state).toBe("applied");
    expect(h.peer.title).toBe("Researcher");
  });
  it("preserves existing elevated permissions", () => {
    const h = harness(); h.peer.approvalMode = "full";
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { modelSelection: { instanceId: "codex", model: "gpt-fixture" } } }])).toThrow(/incompatible/);
  });
  it("routes separately confirmed deletion through lifecycle guards once and never permits self-deletion", async () => {
    const h = harness();
    expect(() => h.service.proposeDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.chief.id, reason: "remove" })).toThrow(/authorized/);
    const request = h.service.proposeDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.peer.id, reason: "User asked to remove Ada" });
    expect(request.detail).toContain("Permanently removes this bot");
    expect(request.detail).toContain("The Data tables only it could reach are deleted too.");
    expect(h.deleteBot).not.toHaveBeenCalled();
    expect((await h.resolve(request.requestId))?.result.bots).toEqual([{ id: h.peer.id, name: "Ada", action: "deleted" }]);
    await h.resolve(request.requestId); expect(h.deleteBot).toHaveBeenCalledTimes(1);
  });
  it("reports storage failure without claiming application", async () => {
    const h = harness(); h.apply.mockImplementation(() => { throw new Error("fixture disk full"); });
    const request = h.propose([specialist("Mira")]);
    expect((await h.resolve(request.requestId))?.result).toMatchObject({ state: "failed", bots: [], error: "fixture disk full" });
    expect(h.store.bots).toHaveLength(2);
  });

  it("refuses a plan that makes a bot Chief, saying where the role lives now, and posts nothing", () => {
    const h = harness();
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { chiefOfStaff: true } }])).toThrow(/set_coordinator in group_setup/);
    expect(h.messages).toHaveLength(0);
  });
  it("does not apply or resurrect a review closed by Stop", async () => {
    const h = harness(); const card = h.propose([specialist("Mira")]);
    Object.assign(h.messages[0].card!, { answered: "unavailable", dismissed: true });
    expect(await h.resolve(card.requestId)).toMatchObject({ result: { state: "cancelled" }, duplicate: true });
    expect(h.apply).not.toHaveBeenCalled();
  });
  it("puts a setup's change to a bot's instructions in that bot's history, where its Changes list can undo it", async () => {
    const h = harness();
    mkdirSync(botFolder(h.peer.id), { recursive: true });
    const request = h.propose([{ action: "update", botId: h.peer.id, fields: { soul: "Verify sources." } }]);
    expect((await h.resolve(request.requestId))?.result.state).toBe("applied");
    await flushProfileHistory(h.peer.id);
    expect(readHistory(h.peer.id).find((row) => row.field === "soul")).toMatchObject({ actor: "bot", via: "team-setup", before: "", after: "Verify sources.", canRestore: true });
  });

  it("renders a soul-only update as a SOUL.md line diff, not a JSON blob", () => {
    const h = harness(); h.peer.soul = "Verify sources.\nCheck citations.";
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: { soul: "Verify sources.\nCheck citations and dates." } }]);
    expect(card.detail).toContain("SOUL.md (");
    expect(card.detail).toContain(" Verify sources.");
    expect(card.detail).toContain("-Check citations.");
    expect(card.detail).toContain("+Check citations and dates.");
    expect(card.detail).not.toContain('"soul":');
  });
  it("labels team-setup field changes with before and after like the profile card", () => {
    const h = harness(); h.peer.title = "Researcher";
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: {
      title: "Research lead", modelSelection: { instanceId: "codex", model: "gpt-fixture" },
    } }]);
    expect(card.detail).toContain('Title: "Researcher" → "Research lead"');
    expect(card.detail).toContain("Default AI and model: claude/sonnet (no variant) → codex/gpt-fixture (no variant)");
  });
  it("shows the model variant on the current selection and its absence on the proposed one", () => {
    const h = harness();
    h.peer.modelSelection = { instanceId: "claude", model: "sonnet", variant: "high" };
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: {
      modelSelection: { instanceId: "codex", model: "gpt-fixture" },
    } }]);
    expect(card.detail).toContain("Default AI and model: claude/sonnet (variant high) → codex/gpt-fixture (no variant)");
  });

  it("switches the model of 40 existing bots in one setup, while still reviewing at most eight new bots", async () => {
    const h = harness();
    const team = Array.from({ length: 39 }, (_, index) => h.bot(`Worker${index}`));
    const switchModel = (bot: BotRecord) => ({ action: "update", botId: bot.id, fields: { modelSelection: { instanceId: "claude", model: "opus" } } });
    const card = h.propose([h.peer, ...team].map(switchModel));
    expect(card.title).toBe("Apply setup for 40 bots?");
    expect((await h.resolve(card.requestId))?.result.state).toBe("applied");
    expect([h.peer, ...team].every((bot) => bot.modelSelection.model === "opus")).toBe(true);
    expect(() => h.propose([h.peer, ...team, h.bot("Extra")].map(switchModel))).toThrow(/at most 40 bots/);
    expect(() => h.propose(Array.from({ length: 9 }, (_, index) => specialist(`New${index}`)))).toThrow(/at most 8 new bots/);
  });

  it("adds a rule to the end of each bot's instructions without restating them, with a diff and one Undo", async () => {
    const h = harness(); h.autoApply.mockReturnValue("level");
    h.peer.soul = "Verify sources.\n"; const blank = h.bot("Blank");
    const add = (bot: BotRecord) => ({ action: "update", botId: bot.id, fields: { soulAppend: "Reply in English." } });
    const preview = h.propose([add(h.peer), add(blank)]);
    expect(preview.detail).toContain(" Verify sources.");
    expect(preview.detail).toContain("+Reply in English.");
    const response = await h.submit([add(h.peer), add(blank)]);
    expect(response).toMatchObject({ state: "applied", applied: true });
    expect(h.peer.soul).toBe("Verify sources.\n\nReply in English.");
    expect(blank.soul).toBe("Reply in English.");
    const twice = h.propose([{ action: "update", botId: blank.id, fields: { soulAppend: "Be brief." } }, { action: "update", botId: blank.id, fields: { soulAppend: "Cite sources." } }]);
    expect(twice.detail).toContain("+Be brief.");
    expect(twice.detail).toContain("+Cite sources.");
    expect(await h.service.undo({ botId: h.chief.id, threadId: h.chief.threadId, requestId: response.requestId })).toMatchObject({ state: "undone" });
    expect(h.peer.soul).toBe("Verify sources.\n");
    expect(blank.soul).toBe("");
  });

  // Deleting a bot takes its data tables (2026-12-22-08), so Undo may only delete what the undone setup made.
  it("deletes on Undo only the bot the setup created, never one that was already there", async () => {
    const h = harness(); h.autoApply.mockReturnValue("level");
    const response = await h.submit([specialist("Mira"), { action: "update", botId: h.peer.id, fields: { title: "Research lead" } }]);
    const created = h.store.bots.find((bot) => bot.name === "Mira")!.id;
    expect(await h.service.undo({ botId: h.chief.id, threadId: h.chief.threadId, requestId: response.requestId })).toMatchObject({ state: "undone" });
    expect(h.deleteBot.mock.calls.map(([id]) => id)).toEqual([created]);
    expect(h.store.bot(h.peer.id)).toBeDefined();
  });

  it("does not promise on the deletion card what a server that keeps data tables will not do", () => {
    vi.stubEnv("DMZ_DATA_CLEANUP", "off");
    const h = harness();
    const request = h.service.proposeDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.peer.id, reason: "remove" });
    expect(request.detail).toContain("Permanently removes this bot");
    expect(request.detail).not.toContain("Data tables");
    expect(request.detail).toContain("Generated project files and shared team computers remain.");
    vi.unstubAllEnvs();
  });

  it("refuses an added rule on a new bot, beside replacement instructions, or where re-saving would redact existing text", () => {
    const h = harness();
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { soul: "New.", soulAppend: "More." } }])).toThrow(/either soul or soulAppend/);
    expect(() => h.propose([{ ...specialist("Mira"), fields: { ...specialist("Mira").fields, soul: undefined, soulAppend: "More." } }])).toThrow(/soulAppend only adds to an existing bot/);
    h.peer.soul = `Use key sk-${"a".repeat(24)} for the API.`;
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { soulAppend: "More." } }])).toThrow(/credential-like text/);
    // Clean on its own, but the added rule completes a pattern that reaches back into the existing text.
    h.peer.soul = "Paste keys after -----BEGIN RSA PRIVATE KEY----- and keep them out of chat.";
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { soulAppend: "Stop at -----END RSA PRIVATE KEY-----." } }])).toThrow(/credential-like text/);
  });
});

describe("team setup that applies on its own", () => {
  it("creates and updates immediately with one settled receipt and an explicit result", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    const append = vi.spyOn(h.store, "appendMessage");
    const response = await h.submit([specialist("Mira"), { action: "update", botId: h.peer.id, fields: { title: "Research lead" } }]);
    expect(response).toMatchObject({ applied: true, state: "applied", result: { state: "applied", bots: [
      { name: "Mira", action: "created" }, { name: "Ada", action: "updated" },
    ] } });
    expect(h.autoApply).toHaveBeenCalledWith(h.chief.id, h.chief.threadId);
    expect(h.peer.title).toBe("Research lead");
    expect(h.apply).toHaveBeenCalledTimes(1);
    expect(h.messages).toHaveLength(1);
    // Applied on its own: nobody's answer, so the Chief's conversation stays the owner's alone.
    expect(append.mock.calls[0][1].card).toMatchObject({ answered: "allow", autoApplied: true, options: [], teamSetupRequest: { resumed: true, result: { state: "applied" } } });
    expect(h.messages.some(({ card }) => card && !card.answered && !card.dismissed)).toBe(false);
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: true, result: { state: "applied" } });
    expect(h.apply).toHaveBeenCalledTimes(1);
  });

  it("waits on the owner's card when the turn is not the owner's, and applies only after their answer", async () => {
    const h = harness(); h.chief.approvalMode = "full";
    const response = await h.submit([specialist("Mira")]);
    expect(response).toMatchObject({ applied: false, state: "pending" });
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.messages[0].card?.answered).toBeUndefined();
    expect(h.messages[0].card?.options).toEqual(["Apply setup", "Cancel"]);
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: false, result: { state: "applied" } });
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: true, result: { state: "applied" } });
    expect(h.apply).toHaveBeenCalledTimes(1);
  });

  it("waits on the card at Full access when it changes or deletes a bot seen by fewer people than the Chief", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access"); h.peer.visibility = { people: ["ada@example.test"] };
    const response = await h.submit([{ action: "update", botId: h.peer.id, fields: { title: "Research lead" } }]);
    expect(response).toMatchObject({ applied: false, state: "pending" });
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.messages[0].card?.options).toEqual(["Apply setup", "Cancel"]);
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: false, result: { state: "applied" } });
    expect(h.peer.title).toBe("Research lead");
    const deletion = await h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.peer.id, reason: "User requested deletion" });
    expect(deletion).toMatchObject({ applied: false, state: "pending" });
    expect(h.deleteBot).not.toHaveBeenCalled();
  });

  it("applies at Full access a change to a bot everyone who sees the Chief also sees, and new bots", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    h.chief.visibility = { people: ["ada@example.test"] }; h.peer.visibility = { people: ["ada@example.test", "bo@example.test"] };
    const response = await h.submit([specialist("Mira"), { action: "update", botId: h.peer.id, fields: { title: "Research lead" } }]);
    expect(response).toMatchObject({ applied: true, state: "applied" });
  });

  it("deletes through the same guarded lifecycle without publishing a pending confirmation", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    const response = await h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.peer.id, reason: "User requested deletion" });
    expect(response).toMatchObject({ state: "applied", applied: true, result: { bots: [{ id: h.peer.id, name: "Ada", action: "deleted" }] } });
    expect(h.store.bot(h.peer.id)).toBeUndefined();
    expect(h.messages[0].card).toMatchObject({ answered: "allow", options: [], teamSetupRequest: { resumed: true } });
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: true, result: { state: "applied" } });
    expect(h.deleteBot).toHaveBeenCalledTimes(1);
  });

  it("does not apply setup or start deletion with an expired invocation", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    const canCommit = vi.fn(() => false);
    const source = { botId: h.chief.id, threadId: h.chief.threadId, canCommit };
    expect(await h.service.submit({ ...source, plan: { reason: "Requested setup", operations: [specialist("Mira")] } }))
      .toMatchObject({ state: "cancelled", applied: false, result: { error: expect.stringContaining("turn has expired") } });
    expect(await h.service.submitDeletion({ ...source, targetBotId: h.peer.id, reason: "remove" }))
      .toMatchObject({ state: "cancelled", applied: false, result: { error: expect.stringContaining("turn has expired") } });
    expect(h.apply).not.toHaveBeenCalled(); expect(h.deleteBot).not.toHaveBeenCalled();
    expect(h.store.bots).toHaveLength(2);
    expect(h.messages.every(({ card }) => card?.expired === true && card.options.length === 0)).toBe(true);
    expect(h.messages.every(({ card }) => !("canCommit" in card!.teamSetupRequest!))).toBe(true);
  });

  it.each(["stopped", "replaced"])("cancels deletion when its invocation is %s during lifecycle checks", async (change) => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    let generation: string | undefined = "original";
    let resume!: () => void;
    const inventory = new Promise<void>((resolve) => { resume = resolve; });
    const remove = h.deleteBot.getMockImplementation()!;
    h.deleteBot.mockImplementation(async (...parameters) => {
      parameters[1]();
      await inventory;
      await remove(...parameters);
    });
    const pending = h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId,
      targetBotId: h.peer.id, reason: "remove", canCommit: () => generation === "original" });
    expect(h.deleteBot).toHaveBeenCalledTimes(1);
    expect(h.store.bot(h.peer.id)).toBe(h.peer);
    generation = change === "stopped" ? undefined : "replacement";
    resume();
    const response = await pending;
    expect(response).toMatchObject({ state: "cancelled", applied: false, result: { error: expect.stringContaining("turn has expired") } });
    expect(h.store.bot(h.peer.id)).toBe(h.peer);
    expect(h.chief.lastTeamSetupReceipt).toBeUndefined();
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: true, result: { state: "cancelled" } });
    expect(h.deleteBot).toHaveBeenCalledTimes(1);
  });

  it("preserves saved deletion when its invocation expires during post-commit cleanup", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    let active = true;
    let resume!: () => void;
    const cleanup = new Promise<void>((resolve) => { resume = resolve; });
    const remove = h.deleteBot.getMockImplementation()!;
    h.deleteBot.mockImplementation(async (...parameters) => {
      await remove(...parameters);
      await cleanup;
      parameters[1]();
    });
    const pending = h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId,
      targetBotId: h.peer.id, reason: "remove", canCommit: () => active });
    expect(h.store.bot(h.peer.id)).toBeUndefined();
    active = false;
    resume();
    const response = await pending;
    expect(response).toMatchObject({ state: "applied", applied: true, result: {
      bots: [{ id: h.peer.id, action: "deleted" }], error: expect.stringContaining("changes were saved"),
    } });
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: true, result: { state: "applied" } });
    expect(h.deleteBot).toHaveBeenCalledTimes(1);
  });

  it("does not retain the invocation lease on the owner's card", async () => {
    const h = harness(); let active = true;
    const response = await h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId,
      targetBotId: h.peer.id, reason: "remove", canCommit: () => active });
    expect(response.state).toBe("pending");
    expect(h.messages[0].card?.teamSetupRequest).not.toHaveProperty("canCommit");
    active = false;
    expect(await h.resolve(response.requestId)).toMatchObject({ result: { state: "applied" } });
    expect(h.deleteBot).toHaveBeenCalledTimes(1);
  });

  it("exempts only the requesting self-update turn, not siblings or other bots", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access"); h.chief.busy = true;
    h.targetBusy.mockImplementation((id, sourceThreadId) => Boolean(h.store.bot(id)?.busy) && sourceThreadId !== h.chief.threadId);
    expect(await h.submit([{ action: "update", botId: h.chief.id, fields: { title: "Updated Chief" } }])).toMatchObject({ state: "applied" });
    expect(h.targetBusy).toHaveBeenCalledWith(h.chief.id, h.chief.threadId);
    h.targetBusy.mockReturnValue(true);
    expect(await h.submit([{ action: "update", botId: h.chief.id, fields: { title: "Must not apply" } }])).toMatchObject({ state: "cancelled", applied: false });
    expect(h.chief.title).toBe("Updated Chief");
    h.peer.busy = true;
    await expect(h.submit([{ action: "update", botId: h.peer.id, fields: { title: "Must not apply" } }])).rejects.toThrow(/Stop @Ada/);
    expect(h.targetBusy).toHaveBeenCalledWith(h.peer.id, undefined);
    expect(h.apply).toHaveBeenCalledTimes(1);
  });

  it("lets a person's DmzBot change a bot an old record files elsewhere", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    const outsider = h.bot("Rex", {});
    expect(await h.submit([{ action: "update", botId: outsider.id, fields: { title: "Applied" } }])).toMatchObject({ state: "applied" });
  });

  it("retains model, scope, source, permission-field and deletion safety checks", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    await expect(h.submit([specialist("Mira", { instanceId: "claude", model: "unknown" })])).rejects.toThrow(/catalog/);
    await expect(h.submit([{ action: "update", botId: h.peer.id, fields: { approvalMode: "full" } }])).rejects.toThrow();
    await expect(h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.chief.id, reason: "remove" })).rejects.toThrow(/authorized/);
    h.peer.busy = true;
    await expect(h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.peer.id, reason: "remove" })).rejects.toThrow(/working/);
    h.removeSource();
    await expect(h.submit([specialist("Mira")])).rejects.toThrow(/conversation/);
    expect(h.messages).toHaveLength(0); expect(h.apply).not.toHaveBeenCalled(); expect(h.deleteBot).not.toHaveBeenCalled();
  });

  it("keeps shared-computer change guards and rechecks the grant before mutation", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    h.validateChange.mockImplementation(() => { throw new TeamSetupError("Team computer is in use", 409); });
    expect(await h.submit([{ action: "update", botId: h.peer.id, fields: { title: "Clerk" } }])).toMatchObject({ state: "cancelled", applied: false, result: { error: "Team computer is in use" } });
    expect(h.validateChange).toHaveBeenCalledWith(h.peer, expect.objectContaining({ title: "Clerk" }));
    h.autoApply.mockReset().mockReturnValueOnce("level").mockReturnValue(null);
    expect(await h.submit([specialist("Mira")])).toMatchObject({ state: "cancelled", applied: false, result: { error: expect.stringContaining("on its own") } });
    expect(h.apply).not.toHaveBeenCalled();
  });

  it("returns failure without an approval card or success claim when storage fails", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    h.apply.mockImplementation(() => { throw new Error("fixture disk full"); });
    const response = await h.submit([specialist("Mira")]);
    expect(response).toMatchObject({ state: "failed", applied: false, result: { state: "failed", bots: [], error: "fixture disk full" } });
    expect(h.store.bots).toHaveLength(2);
    expect(h.messages[0].card).toMatchObject({ expired: true, options: [], teamSetupRequest: { resumed: true } });
    expect(await h.resolve(response.requestId)).toMatchObject({ duplicate: true, result: { state: "failed" } });
    expect(h.apply).toHaveBeenCalledTimes(1);
  });

  it("distinguishes an unapplied deletion failure from saved deletion with cleanup failure", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    const args = { botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.peer.id, reason: "remove" };
    const remove = h.deleteBot.getMockImplementation()!;
    h.deleteBot.mockImplementation(async () => { throw new Error("fixture write failed"); });
    expect(await h.service.submitDeletion(args)).toMatchObject({ state: "failed", applied: false });
    expect(h.store.bot(h.peer.id)).toBe(h.peer);
    h.deleteBot.mockImplementation(async (...parameters) => { await remove(...parameters); throw new Error("fixture cleanup failed"); });
    expect(await h.service.submitDeletion(args)).toMatchObject({ state: "applied", applied: true, result: { error: expect.stringContaining("cleanup needs attention") } });
    expect(h.store.bot(h.peer.id)).toBeUndefined();
  });

  it("preserves an applied result when only writing its settled chat receipt fails", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    vi.spyOn(h.store, "appendMessage").mockImplementation(() => { throw new Error("fixture transcript write failed"); });
    expect(await h.submit([specialist("Mira")])).toMatchObject({ state: "applied", applied: true, result: { error: expect.stringContaining("could not be added") } });
    expect(h.chief.lastTeamSetupReceipt?.result.state).toBe("applied");
    expect(h.apply).toHaveBeenCalledTimes(1);
    expect(h.messages).toHaveLength(0);
  });
});

describe("a bot's MCP servers in team setup", () => {
  it("applies under Full Access like the plan's other changes, and Undo gives back every enabled server", async () => {
    const h = harness(); h.autoApply.mockReturnValue("full-access");
    const response = await h.submit([{ action: "update", botId: h.peer.id, fields: { mcpServers: ["linear", "hindsight", "linear"] } }]);
    expect(response).toMatchObject({ applied: true, state: "applied" });
    expect(response.detail).toContain("MCP servers it can use: every enabled server → linear, hindsight");
    expect(response.detail).toContain("Other execution permissions are unchanged.");
    expect(h.peer.mcpServers).toEqual(["linear", "hindsight"]);
    expect(await h.service.undo({ botId: h.chief.id, threadId: h.chief.threadId, requestId: response.requestId })).toMatchObject({ state: "undone" });
    expect(Array.isArray(h.apply.mock.calls.at(-1)![0].operations[0].fields.mcpServers)).toBe(false);
  });
  it("waits on the person's card below Full Access, like the plan's other changes, then applies the list they confirmed", async () => {
    const h = harness();
    const response = await h.submit([{ action: "update", botId: h.peer.id, fields: { mcpServers: ["hindsight"] } }]);
    expect(response).toMatchObject({ applied: false, state: "pending" });
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.messages[0].card?.options).toEqual(["Apply setup", "Cancel"]);
    expect(await h.resolve(response.requestId)).toMatchObject({ result: { state: "applied" } });
    expect(h.peer.mcpServers).toEqual(["hindsight"]);
  });
  it("cancels when the bot's list changed after the card was shown", async () => {
    const h = harness();
    const card = h.propose([{ action: "update", botId: h.peer.id, fields: { mcpServers: ["hindsight"] } }]);
    h.peer.mcpServers = ["linear"];
    expect((await h.resolve(card.requestId))?.result.state).toBe("cancelled");
    expect(h.peer.mcpServers).toEqual(["linear"]);
  });
  it("refuses a new bot, an unknown server, another bot's own server, and a busy bot", () => {
    const h = harness();
    expect(() => h.propose([{ ...specialist("Mira"), fields: { ...specialist("Mira").fields, mcpServers: ["hindsight"] } }])).toThrow(/existing bot/);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { mcpServers: ["nope"] } }])).toThrow(/no such server/);
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { mcpServers: ["clive-notes"] } }])).toThrow(/another bot/);
    h.peer.busy = true;
    expect(() => h.propose([{ action: "update", botId: h.peer.id, fields: { mcpServers: ["hindsight"] } }])).toThrow(/Stop @Ada/);
    expect(h.messages).toHaveLength(0);
  });
});

describe("team setup below Full access", () => {
  const undo = (h: ReturnType<typeof harness>, requestId: string) => h.service.undo({ botId: h.chief.id, threadId: h.chief.threadId, requestId });

  it("applies at Ask with no card, and Undo deletes the unused bot it created, once", async () => {
    const h = harness(); h.autoApply.mockReturnValue("level");
    const response = await h.submit([specialist("Mira")]);
    expect(response).toMatchObject({ state: "applied", applied: true, appliedBy: "level" });
    const created = h.store.bots.find((bot) => bot.name === "Mira")!;
    expect(h.messages[0].card).toMatchObject({ answered: "allow", autoApplied: true, options: [], teamSetupRequest: { undo: { created: [created.id] } } });
    expect(await undo(h, response.requestId)).toEqual({ claimed: true, state: "undone" });
    expect(h.deleteBot).toHaveBeenCalledWith(created.id, expect.any(Function));
    expect(h.store.bot(created.id)).toBeUndefined();
    expect(h.messages[0].card?.undone).toBe(true);
    expect(await undo(h, response.requestId)).toEqual({ claimed: true, state: "already_undone" });
  });

  it("gives updated bots back what the card showed and deletes the one it created", async () => {
    const h = harness(); h.autoApply.mockReturnValue("level"); h.peer.title = "Analyst";
    const response = await h.submit([specialist("Mira"), { action: "update", botId: h.peer.id, fields: { title: "Research lead" } }]);
    expect(h.peer.title).toBe("Research lead");
    expect(await undo(h, response.requestId)).toMatchObject({ state: "undone" });
    expect(h.peer.title).toBe("Analyst");
    expect(h.store.bots.some((bot) => bot.name === "Mira")).toBe(false);
  });

  it("refuses Undo, changing nothing, once a bot it touched changed or the new bot was used", async () => {
    const h = harness(); h.autoApply.mockReturnValue("level");
    const updated = await h.submit([{ action: "update", botId: h.peer.id, fields: { title: "Research lead" } }]);
    h.peer.title = "Person's title";
    expect(await undo(h, updated.requestId)).toMatchObject({ state: "invalid", stale: true, error: "Changed since, so it can't be undone here." });
    expect(h.peer.title).toBe("Person's title");
    const created = await h.submit([specialist("Mira")]);
    h.messages.push({ id: "person-line", role: "user" });
    expect(await undo(h, created.requestId)).toMatchObject({ state: "invalid", stale: true });
    expect(h.deleteBot).not.toHaveBeenCalled();
  });

  it("refuses Undo up front, deleting none of the bots it created, while one of them may not be deleted, and undoes it all once it may", async () => {
    const h = harness(); h.autoApply.mockReturnValue("level");
    const response = await h.submit([specialist("Mira"), specialist("Noor")]);
    const noor = h.store.bots.find((bot) => bot.name === "Noor")!;
    h.deletionRefusal.mockImplementation((id) => id === noor.id ? "Hand back control of this bot's computer before deleting it" : null);
    expect(await undo(h, response.requestId)).toMatchObject({ state: "invalid", error: "Hand back control of this bot's computer before deleting it" });
    expect(h.deleteBot).not.toHaveBeenCalled();
    expect(h.store.bots.filter((bot) => ["Mira", "Noor"].includes(bot.name))).toHaveLength(2);
    h.deletionRefusal.mockImplementation(() => null);
    expect(await undo(h, response.requestId)).toEqual({ claimed: true, state: "undone" });
    expect(h.store.bots.some((bot) => ["Mira", "Noor"].includes(bot.name))).toBe(false);
  });

  it("deletes a teammate at Ask with no card and no Undo", async () => {
    const h = harness(); h.autoApply.mockReturnValue("level");
    const response = await h.service.submitDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: h.peer.id, reason: "User requested deletion" });
    expect(response).toMatchObject({ state: "applied", applied: true });
    expect(h.store.bot(h.peer.id)).toBeUndefined();
    expect(h.messages[0].card?.teamSetupRequest?.undo).toBeUndefined();
    expect(await undo(h, response.requestId)).toMatchObject({ state: "invalid", status: 409 });
  });
});

describe("DmzBot's Chief-level team setup", () => {
  const plan = (operations: unknown[]) => ({ reason: "Requested specialist setup", operations });

  it("lets the person's DmzBot add a specialist", () => {
    const h = harness();
    const maus = h.bot("Maus", { defaultBot: {} });
    const request = h.service.propose({ botId: maus.id, threadId: maus.threadId, plan: plan([specialist("Scout")]) });
    expect(request.detail).toContain("Scout");
  });


  it("refuses a Team Cloud User's DmzBot, which holds no more than its member", () => {
    const h = harness();
    const maus = h.bot("Maus", { defaultBot: { person: "user@example.com" } });
    expect(() => h.service.propose({ botId: maus.id, threadId: maus.threadId, plan: plan([specialist("Scout")]) }))
      .toThrow(/Only a group's coordinator or DmzBot can propose team setup/);
  });

  it("never lets a Chief delete DmzBot", () => {
    const h = harness();
    const maus = h.bot("Maus", { defaultBot: {} });
    expect(() => h.service.proposeDeletion({ botId: h.chief.id, threadId: h.chief.threadId, targetBotId: maus.id, reason: "remove" }))
      .toThrow(/Maus can't be deleted or archived/);
  });
});

describe("a Chief making bots, whatever the plan", () => {
  const SELECTION = { instanceId: "claude", model: "sonnet" };
  const specialist = (key: string) => ({ action: "create", key, fields: { name: key, title: "Specialist", soul: "Work.", modelSelection: SELECTION } });
  /** Clive and Ada are two; `others` more makes the count. */
  const full = (others: number) => {
    const app = harness();
    for (let i = 0; i < others; i++) app.bot(`Other${i}`);
    return app;
  };

  it("proposes a sixth bot and more: making them is never refused for the plan", () => {
    const app = full(10);
    expect(app.propose([specialist("Scout"), specialist("Writer")]).requestId).toBeTruthy();
  });

  it("applies a whole setup past five bots", async () => {
    const app = full(4);
    app.autoApply.mockReturnValue({ source: "profile" } as never);
    await app.submit([specialist("Scout"), specialist("Writer")]);
    expect(app.apply).toHaveBeenCalledTimes(1);
  });

  it("still holds the workspace's own ceiling", () => {
    const app = full(97);
    expect(() => app.propose([specialist("Scout"), specialist("Writer")])).toThrow(expect.objectContaining({ status: 409, message: "This setup exceeds the workspace bot limit" }));
  });
});

describe("a new bot made in a group", () => {
  const group = { unitId: "south", name: "Sul", by: ["person:gina"], approvalMode: "auto" as const, capabilityProfile: "support" as const };
  const make = (h: ReturnType<typeof harness>) => h.service.submit({ botId: h.chief.id, threadId: h.chief.threadId, group, plan: { reason: "r", operations: [specialist("Clerk")] } });

  it("says so on the card, applies the group's level and hands the bot over to the group", async () => {
    const h = harness(undefined, () => "ask");
    const asked = await make(h) as { requestId: string; detail: string };
    expect(asked.detail).toContain("Sul");
    expect(h.placed).not.toHaveBeenCalled();
    expect((await h.resolve(asked.requestId))?.result.state).toBe("applied");
    expect(h.apply).toHaveBeenCalledWith(expect.objectContaining({ group }), "auto");
    expect(h.placed).toHaveBeenCalledWith(group, expect.objectContaining({ name: "Clerk" }));
  });

  it("is cancelled at the yes when who asked may no longer put a bot there", async () => {
    const h = harness();
    const asked = await make(h) as { requestId: string };
    h.groupRefusal.mockReturnValue("no longer yours");
    expect((await h.resolve(asked.requestId))?.result).toMatchObject({ state: "cancelled", bots: [] });
    expect(h.placed).not.toHaveBeenCalled();
  });

  it("cannot be asked for from the plan the model writes", () => {
    const h = harness();
    expect(() => h.propose([{ ...specialist("Clerk"), fields: { ...specialist("Clerk").fields, unitId: "south" } }])).toThrow();
    expect(() => h.service.propose({ botId: h.chief.id, threadId: h.chief.threadId, plan: { reason: "r", operations: [specialist("Clerk")], group } })).toThrow();
  });
});

describe("team setup by a group's coordinator that is no Chief (ADR 0033)", () => {
  const unit = { parentId: null, defaultLevel: "chat" as const, archived: false };
  beforeAll(() => configureUnitAccess({
    read: () => ({ units: new Map([["u1", unit], ["u2", unit]]), people: new Map(), coordinators: new Map([["u1", "Lead"]]) }),
    active: () => new Set(),
  }));
  afterAll(() => configureUnitAccess(null));

  const setup = () => {
    const h = harness();
    const lead = h.bot("Lead", { unitId: "u1" }), mine = h.bot("Mine", { unitId: "u1" }), sibling = h.bot("Sibling", { unitId: "u2" });
    const group = { unitId: "u1", name: "Sales", by: ["ana"] };
    const propose = (operations: unknown[], more: { group?: typeof group } = {}) =>
      h.service.propose({ botId: lead.id, threadId: lead.threadId, plan: { reason: "Requested", operations }, ...(more.group ? { group: more.group } : {}) });
    return { h, lead, mine, sibling, group, propose };
  };
  const rename = (botId: string) => ({ action: "update", botId, fields: { title: "Clerk" } });

  it("changes and deletes a bot of its group, and no other, whatever the department", () => {
    const t = setup();
    expect(t.propose([rename(t.mine.id)]).requestId).toBeTruthy();
    // Same department as the coordinator, another group.
    expect(() => t.propose([rename(t.sibling.id)])).toThrow(TeamSetupError);
    expect(() => t.h.service.proposeDeletion({ botId: t.lead.id, threadId: t.lead.threadId, targetBotId: t.sibling.id, reason: "x" })).toThrow(TeamSetupError);
  });

  it("creates only in its own group", () => {
    const t = setup();
    expect(t.propose([specialist("New")], { group: t.group }).requestId).toBeTruthy();
    expect(() => t.propose([specialist("New")])).toThrow(/your group/);
    expect(() => t.propose([specialist("New")], { group: { ...t.group, unitId: "u2" } })).toThrow(/your group/);
  });

  it("sets up a bot of its group shown to other people, only on the person's card, and never deletes it", async () => {
    const t = setup();
    t.h.autoApply.mockReturnValue("full-access");
    const theirs = t.h.bot("Theirs", { unitId: "u1", visibility: { people: ["ada@example.test"] } });
    const response = await t.h.service.submit({ botId: t.lead.id, threadId: t.lead.threadId, plan: { reason: "Requested", operations: [rename(theirs.id)] } });
    expect(response).toMatchObject({ applied: false, state: "pending" });
    expect(t.h.apply).not.toHaveBeenCalled();
    expect((await t.h.service.resolve({ botId: t.lead.id, threadId: t.lead.threadId, requestId: response.requestId, behavior: "allow" }))?.result.state).toBe("applied");
    expect(() => t.h.service.proposeDeletion({ botId: t.lead.id, threadId: t.lead.threadId, targetBotId: theirs.id, reason: "x" })).toThrow(TeamSetupError);
  });

  it("names no Chief", () => {
    const t = setup();
    expect(() => t.propose([{ action: "update", botId: t.mine.id, fields: { chiefOfStaff: true } }])).toThrow(/coordinator is set in Groups|Unrecognized key/);
  });
});
