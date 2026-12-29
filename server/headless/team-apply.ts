// Not atomic: a refused step stops the run, says what was already done, and exits 1; running it again carries on.
import { connectionsOf } from "../../shared/connections.ts";
import type { BotCreateResponse } from "../../shared/wire.ts";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix, resolve } from "node:path";

import { stringify as stringifyYaml } from "yaml";

import type { Permission } from "../../shared/identity/permissions.ts";
import { approvalModeFor } from "../../shared/approval-mode.ts";
import { assertToolScopeSupported } from "../../shared/tool-scope-support.ts";
import { lineDiff } from "../../shared/line-diff.ts";
import { mask, redactSecretsInText } from "../../shared/redact.ts";
import { offeredEffortLevels } from "../../shared/wire.ts";
import { describeMs, EXIT, flag, HeadlessError, parseDuration, usageError } from "./args.ts";
import { explain, type HeadlessClient } from "./client.ts";
import type { VerbContext, VerbOutcome } from "./context.ts";
import { botFieldsNeedTrust } from "../identity/trust-fields.ts";
import { groupNamed, readGroups } from "./team-groups.ts";
import { applyEngine, ENGINE_KINDS, readSecret } from "./engine.ts";
import { everyTool, loadTeamFile, type DesiredBot, type TeamFile } from "./team-file.ts";

type Rec = Record<string, any>;
const enc = encodeURIComponent;
const key = (name: string | undefined) => (name ?? "").trim().toLowerCase();
const APPROVAL_LABEL: Record<string, string> = { ask: "Ask", edits: "Accept edits", auto: "Auto", full: "Full access", custom: "Custom" };

export interface ApplyOptions {
  apply: boolean;
  prune: boolean;
  rotateSecrets: boolean;
  /** Activate the groups this run makes; the plan says it. */
  activate?: boolean;
  waitIdleMs: number;
  env: NodeJS.ProcessEnv;
  /** Who applies, as `--as` resolved them: whoever a new group is answered by. Without it, no group is made. */
  person?: string;
  progress?(event: Rec): void;
}

export interface Tally {
  lines: string[];
  created: number;
  changed: number;
  unchanged: number;
  deleted: number;
  writes: number;
  /** The groups this run made. */
  made: { id: string; name: string }[];
  /** The groups it could not make, with --activate asked of it. */
  refused: string[];
  /** The permissions beyond bots.manage that the writes of this plan ask of the person: the route table's by what the plan does, and bots.trust for the bot fields that take it. */
  needs: Set<Permission>;
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item) => b.includes(item));
const canonicalScope = (scope: Rec | null | undefined) => everyTool(scope) ? "every tool"
  : JSON.stringify(Object.fromEntries(["allow", "deny"].filter((field) => Array.isArray(scope![field])).map((field) => [field, [...new Set(scope![field] as string[])].sort()])));

const lines = (n: number) => `${n} line${n === 1 ? "" : "s"}`;

function changedLines(before: string, after: string): number {
  const diff = lineDiff(before.trimEnd(), after.trimEnd());
  return Math.max(diff.filter((line) => line.startsWith("+")).length, diff.filter((line) => line.startsWith("-")).length);
}

export function botPatch(desired: DesiredBot, echo: Rec): { patch: Rec; changes: string[] } {
  const patch: Rec = {};
  const changes: string[] = [];
  if (echo.name !== desired.name) { patch.name = desired.name; changes.push(`renamed from "${echo.name}"`); }
  if (desired.title !== undefined && (echo.title ?? "") !== desired.title) { patch.title = desired.title; changes.push(`title "${echo.title ?? ""}" → "${desired.title}"`); }
  if (desired.description !== undefined && (echo.description ?? "") !== desired.description) { patch.description = desired.description; changes.push("description changed"); }
  if (desired.soul !== undefined && (echo.soul ?? "").trimEnd() !== desired.soul.trimEnd()) {
    patch.soul = desired.soul.trimEnd();
    changes.push(echo.soul ? `soul ${lines(changedLines(echo.soul ?? "", desired.soul))} changed` : `soul set (${lines(desired.soul.trimEnd().split("\n").length)})`);
  }
  if (desired.model || desired.effort) {
    const current: Rec = echo.modelSelection ?? {};
    const instanceId = desired.model?.instanceId ?? current.instanceId;
    const model = desired.model?.model ?? current.model;
    if (current.instanceId !== instanceId || current.model !== model || (desired.effort !== undefined && current.effort !== desired.effort)) {
      const effort = desired.effort ?? (instanceId === current.instanceId ? current.effort : undefined);
      patch.modelSelection = { instanceId, model, ...(effort ? { effort } : {}) };
      patch.requireAvailableModel = true;
      changes.push(`model ${current.instanceId}/${current.model}${current.effort ? ` (${current.effort})` : ""} → ${instanceId}/${model}${effort ? ` (${effort})` : ""}`);
    }
  }
  const approval = approvalModeFor(echo);
  if (desired.approval && approval !== desired.approval) {
    patch.approvalMode = desired.approval;
    patch.applyToAllThreads = true;
    changes.push(`approval ${APPROVAL_LABEL[approval]} → ${APPROVAL_LABEL[desired.approval]}`);
  }
  const computer = echo.computer ?? "auto";
  if (desired.computer && computer !== desired.computer) {
    patch.computer = desired.computer === "auto" ? null : desired.computer;
    changes.push(`computer ${computer} → ${desired.computer}`);
  }
  if (desired.cwd && echo.cwd !== desired.cwd) { patch.cwd = desired.cwd; changes.push(`folder ${echo.cwd ?? "default"} → ${desired.cwd}`); }
  if (desired.browser) {
    if ((echo.browser !== false) !== desired.browser.enabled) { patch.browser = desired.browser.enabled; changes.push(`browser ${desired.browser.enabled ? "on" : "off"}`); }
    if (desired.browser.profile !== undefined && echo.browserProfile !== desired.browser.profile) {
      patch.browserProfile = desired.browser.profile;
      changes.push(`browser profile ${echo.browserProfile ?? "its own"} → ${desired.browser.profile}`);
    }
  }
  if (desired.tools !== undefined && canonicalScope(echo.toolScope) !== canonicalScope(desired.tools)) {
    // null clears the selection on the server: every tool
    patch.toolScope = desired.tools;
    changes.push(desired.tools === null ? "tools: every tool" : "tools changed");
  }
  return { patch, changes };
}

/** What the file limits a new bot to, sent with the request that makes it. Security: a bot made first and limited after is
 * open in between, and stays open when the second request is refused. */
export function newBotSettings({ soul, approval, computer, cwd, browser, tools }: DesiredBot): Rec {
  return {
    ...(soul !== undefined ? { soul: soul.trimEnd() } : {}),
    ...(approval ? { approvalMode: approval } : {}),
    ...(computer ? { computer: computer === "auto" ? null : computer } : {}),
    ...(cwd ? { cwd } : {}),
    ...(browser ? { browser: browser.enabled, ...(browser.profile !== undefined ? { browserProfile: browser.profile } : {}) } : {}),
    ...(tools ? { toolScope: tools } : {}),
  };
}

const describeNew = (bot: DesiredBot, grouped: boolean) => [
  !grouped || !bot.team ? "" : bot.chief === true ? `coordinator of ${bot.team}` : `team ${bot.team}`,
  bot.model ? `${bot.model.instanceId}/${bot.model.model}` : "",
  bot.approval ? APPROVAL_LABEL[bot.approval] : "",
  bot.computer && bot.computer !== "auto" ? `computer ${bot.computer}` : "",
].filter(Boolean).join(" · ");

export async function reconcile(client: HeadlessClient, file: TeamFile, options: ApplyOptions): Promise<Tally> {
  const tally: Tally = { lines: [], created: 0, changed: 0, unchanged: 0, deleted: 0, writes: 0, made: [], refused: [], needs: new Set() };
  const note = (line: string, kind: "created" | "changed" | "unchanged" | "deleted" | "kept") => {
    if (kind !== "unchanged") tally.lines.push(line);
    if (kind !== "kept") tally[kind] += 1;
  };
  const write = async (path: string, init: RequestInit): Promise<any> => { tally.writes += 1; return client.json(path, init); };
  const tool = async (name: string, args: Rec): Promise<any> => { tally.writes += 1; return client.tool(name, args); };
  const fleet = async () => client.json<Rec>("/api/bots?messages=0");
  const groups = await readGroups(client);
  groups.structure &&= options.person !== undefined;
  if (groups.structure === false && groups.asked && !options.apply) {
    options.progress?.({ event: "warning", warning: "no group is made: that takes org.manage, so bots are applied without a team" });
  }
  const groupIds = new Map<string, string>();
  /** The group of a team, once it exists. */
  const unitOf = (team: string | undefined) => (team === undefined ? undefined : groupIds.get(key(team)));
  const findBot = (bots: Rec[], name: string, team?: string) => {
    const inTeam = (bot: Rec) => Number(unitOf(team) !== undefined && groups.botUnit.get(bot.id) === unitOf(team));
    return bots.filter((bot) => key(bot.name) === key(name)).sort((a, b) => inTeam(b) - inTeam(a) || Number(Boolean(a.hidden)) - Number(Boolean(b.hidden)))[0];
  };

  if (file.engines.length) {
    const config = await client.json<Rec>("/api/config");
    const instances: Rec[] = (await client.json<Rec>("/api/instances")).instances ?? [];
    for (const engine of file.engines) {
      const spec = ENGINE_KINDS[engine.kind]!;
      const status: Rec = config[spec.config] ?? {};
      const onlyClaudeApi = engine.kind === "claude" && engine.everyClaudeBot === false;
      const needsKey = status.configured !== true || options.rotateSecrets;
      const instanceId = onlyClaudeApi ? spec.apiInstance! : spec.instance;
      const install = engine.install === true && instances.find((instance) => instance.instanceId === instanceId)?.snapshot?.state !== "available";
      const keyValue = needsKey ? readSecret(engine.key, options.env, `engine ${engine.kind} key`) : "";
      // A secret base URL is read only when it is written or compared, and never shown.
      const secretUrl = engine.baseUrl !== undefined && typeof engine.baseUrl !== "string";
      const baseUrl = engine.baseUrl === undefined ? undefined : typeof engine.baseUrl === "string" ? engine.baseUrl
        : needsKey || typeof status.url === "string" ? readSecret(engine.baseUrl, options.env, `engine ${engine.kind} base URL`) : undefined;
      const request = { kind: engine.kind, key: keyValue, ...(baseUrl ? { baseUrl } : {}), onlyClaudeApi, rotate: options.rotateSecrets, install, dryRun: !options.apply,
        ...(options.progress ? { progress: options.progress } : {}) };
      const result = await applyEngine(client, request);
      if (options.apply && (result.changed.length || install)) tally.writes += (result.changed.length ? 1 : 0) + (install ? 1 : 0);
      if (!needsKey && engine.baseUrl !== undefined && typeof status.url !== "string") {
        note(`engine ${engine.kind}: its key is already set and the server does not show its base URL, so the file's was not compared (--rotate-secrets writes both)`, "kept");
      }
      if (!result.changed.length && !install) { note(`engine ${engine.kind}: already set`, "unchanged"); continue; }
      tally.needs.add("providers.manage");
      note(`engine ${engine.kind}: ${[...result.changed.map((field: string) => field === "key" ? `key ${mask(keyValue)}` : field === "everyClaudeBot" ? (onlyClaudeApi ? "only Claude (API key) bots use the key" : "every Claude bot uses the key") : secretUrl ? "base URL set" : `base URL ${baseUrl}`),
        ...(install ? ["install"] : [])].join(" · ")}`, status.configured === true ? "changed" : "created");
    }
  }

  const teamNames: string[] = [];
  for (const name of [...file.teams.map((team) => team.name), ...file.bots.map((bot) => bot.team), ...file.rooms.map((room) => room.team)]) {
    if (name && !teamNames.some((known) => key(known) === key(name))) teamNames.push(name);
  }
  // A team is a group. Who may not make groups gets the bots without one.
  for (const name of teamNames) {
    const brief = file.teams.find((team) => key(team.name) === key(name))?.brief;
    const briefWords = (current: string) => current.trim() ? `brief ${lines(changedLines(current, brief!))} changed` : `brief set (${lines(brief!.trimEnd().split("\n").length)})`;
    if (!groups.structure) {
      if (brief !== undefined) note(`team "${name}": brief not written (a brief is a group's context, which takes org.manage)`, "kept");
      if (options.activate && !groupNamed(groups, name)) {
        note(`group "${name}": not made, so not activated (making a group takes org.manage)`, "kept");
        tally.refused.push(name);
      }
      continue;
    }
    const found = groupNamed(groups, name);
    if (found?.assembling && options.activate) note(`group "${name}": still being put together, and left so (--activate is for the groups this run makes; activate it in Groups)`, "kept");
    // A new group takes no work until who manages it activates it (2026-12-27-88).
    const parts: string[] = found ? [] : [options.activate ? "create" : "create, to be activated in Groups"];
    let id = found?.id;
    if (!id && options.apply) {
      id = (await write("/api/org/units", { method: "POST", body: JSON.stringify({ name }) })).unit.id as string;
      tally.made.push({ id, name });
    }
    // A bot enters no group nobody is in: whoever applies answers for it.
    if (options.apply && !found?.people.length) {
      await write(`/api/org/units/${enc(id!)}/people/${enc(options.person!)}`, { method: "PUT", body: JSON.stringify({ role: "responsible" }) });
    }
    if (brief !== undefined) {
      const current = found ? String((await client.json<Rec>(`/api/org/units/${enc(found.id)}/context`)).text ?? "") : "";
      if (current.trimEnd() !== brief.trimEnd()) {
        parts.push(briefWords(current));
        if (options.apply) await write(`/api/org/units/${enc(id!)}/context`, { method: "PUT", body: JSON.stringify({ text: brief.trimEnd() }) });
      }
    }
    if (!found && options.activate) {
      const starts = file.bots.filter((bot) => bot.team && key(bot.team) === key(name)).map((bot) => bot.name);
      parts.push(`activate (${starts.length ? `${starts.join(", ")} start${starts.length === 1 ? "s" : ""} to take work` : "it has no bots yet"})`);
    }
    if (id) groupIds.set(key(name), id);
    if (parts.length) note(`group "${name}": ${parts.join(" · ")}`, found ? "changed" : "created");
    else note("", "unchanged");
  }

  const instances: Rec[] = (await client.json<Rec>("/api/instances")).instances ?? [];
  // Check every bot before any bot is written, so one run lists every bad model or effort instead of stopping partway.
  const refused: string[] = [];
  for (const desired of file.bots.filter((bot) => bot.model)) {
    const { instanceId, model } = desired.model!;
    const instance = instances.find((candidate) => candidate.instanceId === instanceId);
    if (!instance) { refused.push(`bot "${desired.name}": no engine "${instanceId}" here`); continue; }
    if (instance.snapshot?.state !== "available") continue;
    const offered = [instance.models?.default, ...(instance.models?.options ?? []).map((option: Rec) => option.id)];
    if (!offered.includes(model)) { refused.push(`bot "${desired.name}": ${instanceId} offers no model "${model}"`); continue; }
    const efforts: readonly string[] = offeredEffortLevels(instance, model);
    if (desired.effort !== undefined && !efforts.includes(desired.effort)) {
      refused.push(`bot "${desired.name}": ${instanceId}/${model} offers no effort "${desired.effort}" (${efforts.length ? `try ${efforts.join(", ")}` : "leave effort out"})`);
    }
  }
  if (refused.length) throw new HeadlessError(refused.join("\n"), EXIT.failed, "dmzbot models lists the engines and their models");
  let current = await fleet();
  const existingFor = (desired: DesiredBot): Rec | undefined =>
    (desired.was ? findBot(current.bots ?? [], desired.was, desired.team) : undefined) ?? findBot(current.bots ?? [], desired.name, desired.team);
  for (const desired of file.bots.filter((bot) => bot.was)) {
    const old = findBot(current.bots ?? [], desired.was!, desired.team);
    const taken = findBot(current.bots ?? [], desired.name, desired.team);
    if (old && taken && old.id !== taken.id) {
      throw new HeadlessError(`bot "${desired.name}": both "${old.name}" (its was:) and "${taken.name}" exist, so the rename would make two bots of one name`, EXIT.failed,
        "delete or rename one of them, or take was: out of the file");
    }
  }
  let workspaceDefault: string | undefined;
  for (const desired of file.bots) {
    if (!desired.tools) continue;
    const existing = existingFor(desired);
    if (!desired.model && !existing) workspaceDefault ??= (await client.json<Rec>("/api/bot-defaults")).modelSelection?.instanceId;
    const instanceId = desired.model?.instanceId ?? existing?.modelSelection?.instanceId ?? workspaceDefault;
    const driverKind = instances.find((instance) => instance.instanceId === instanceId)?.driverKind;
    if (typeof driverKind !== "string") continue;
    try {
      assertToolScopeSupported(driverKind, desired.tools);
    } catch (error) {
      throw new HeadlessError(`bot "${desired.name}": ${error instanceof Error ? error.message : String(error)}`, EXIT.failed,
        "this engine limits only MCP tools (mcp:SERVER:TOOL): leave native tools out of its selection, or give the bot an engine that can limit them (docs/tool-selection.md)");
    }
  }
  const created = new Set<string>();
  for (const desired of file.bots) {
    const existing = existingFor(desired);
    if (!existing) {
      note(`bot "${desired.name}": create${describeNew(desired, groups.structure) ? ` (${describeNew(desired, groups.structure)})` : ""}`, "created");
      created.add(key(desired.name));
      tally.needs.add("bots.create");
      // What the file sets on the new bot, taken against a bare one: the folder, computer and approval fields take bots.trust.
      if (botFieldsNeedTrust(botPatch(desired, { name: desired.name }).patch)) tally.needs.add("bots.trust");
      if (!options.apply) continue;
      const settings = newBotSettings(desired), unitId = groups.structure ? unitOf(desired.team) : undefined;
      const made = await write("/api/bots", { method: "POST", body: JSON.stringify({
        useDefaults: false, name: desired.name, ...(desired.title !== undefined ? { title: desired.title } : {}),
        ...(desired.description !== undefined ? { description: desired.description } : {}),
        ...(desired.model ? { modelSelection: { ...desired.model, ...(desired.effort ? { effort: desired.effort } : {}) }, requireAvailableModel: true } : {}),
        ...(desired.connections?.length ? { connections: desired.connections } : {}), ...(Object.keys(settings).length ? { settings } : {}), ...(unitId !== undefined ? { unitId } : {}),
      }) });
      if (unitId !== undefined) groups.botUnit.set(made.bot.id, unitId);
      const missing = (made.missing ?? []) as NonNullable<BotCreateResponse["missing"]>;
      if (missing.length) note(`bot "${desired.name}": not connected: ${missing.map(({ item, who }) => `${item} (${who === "manages-bot" ? "ask who manages the bot" : `it takes ${who}`})`).join(", ")}`, "kept");
      // Nothing is left, unless a field of the file is missing above.
      const { patch } = botPatch(desired, made.bot);
      if (Object.keys(patch).length) await write(`/api/bots/${enc(made.bot.id)}`, { method: "PATCH", body: JSON.stringify(patch) });
      continue;
    }
    if (desired.connections) {
      // Connecting asks a person's yes, which no file gives.
      const has = connectionsOf(existing), more = desired.connections.filter((one) => !has.includes(one)), less = has.filter((one) => !desired.connections!.includes(one));
      const left = [more.length ? `connect ${more.join(", ")}` : "", less.length ? `disconnect ${less.join(", ")}` : ""].filter(Boolean).join(" and ");
      if (left) note(`bot "${desired.name}": connections left as they are: ${left} in the web app`, "kept");
    }
    const { patch, changes } = botPatch(desired, existing);
    if (!changes.length) { note("", "unchanged"); continue; }
    note(`bot "${desired.name}": update ${changes.join("; ")}`, "changed");
    if (botFieldsNeedTrust(patch)) tally.needs.add("bots.trust");
    if (!options.apply) continue;
    if (existing.busy) await waitIdle(client, existing, options.waitIdleMs);
    await write(`/api/bots/${enc(existing.id)}`, { method: "PATCH", body: JSON.stringify(patch) });
  }
  if (options.apply) current = await fleet();
  const named = (name: string) => file.bots.find((bot) => key(bot.name) === key(name));
  const botId = (name: string) => {
    const desired = named(name);
    const team = desired?.team;
    return (findBot(current.bots ?? [], name, team) ?? (desired?.was ? findBot(current.bots ?? [], desired.was, team) : undefined))?.id as string | undefined;
  };

  for (const desired of groups.structure ? file.bots.filter((bot) => bot.team) : []) {
    const id = botId(desired.name);
    const unit = unitOf(desired.team);
    const before = id === undefined ? undefined : groups.botUnit.get(id);
    if (id !== undefined && unit !== undefined && before === unit) continue;
    if (!created.has(key(desired.name))) {
      const was = groups.units.find((one) => one.id === before)?.name;
      note(`bot "${desired.name}": group ${was ? `"${was}"` : "none"} → "${desired.team}"`, "changed");
    }
    if (!options.apply) continue;
    const bot = (current.bots ?? []).find((candidate: Rec) => candidate.id === id);
    if (bot?.busy) await waitIdle(client, bot, options.waitIdleMs);
    await write(`/api/bots/${enc(id!)}/unit`, { method: "PUT", body: JSON.stringify({ unitId: unit }) });
  }

  for (const desired of file.bots.filter((bot) => bot.skills.length)) {
    const id = botId(desired.name);
    const listing: Rec[] = id ? (await client.json<Rec>(`/api/bots/${enc(id)}/skills`)).skills ?? [] : [];
    for (const skill of desired.skills) {
      const installed = listing.find((entry) => entry.name === skill.name);
      const sha = createHash("sha256").update(skill.text).digest("hex");
      const same = installed && (installed.sha256 === sha || (await client.json<Rec>(`/api/bots/${enc(id!)}/skills/${enc(skill.name)}`)).text === skill.text);
      const template = { name: skill.name, description: skill.description, warnings: [], source: `team file ${basename(file.path)}: ${skill.file}`, text: skill.text, enabled: skill.enabled };
      if (!installed) {
        if (!created.has(key(desired.name))) note(`skill "${skill.name}" for "${desired.name}": add`, "created");
        if (options.apply) await write(`/api/bots/${enc(id!)}/skill-template`, { method: "POST", body: JSON.stringify(template) });
      } else if (!same) {
        note(`skill "${skill.name}" for "${desired.name}": replace with ${skill.file}`, "changed");
        if (options.apply) {
          await write(`/api/bots/${enc(id!)}/skills/${enc(skill.name)}`, { method: "DELETE" });
          await write(`/api/bots/${enc(id!)}/skill-template`, { method: "POST", body: JSON.stringify(template) });
        }
      } else if (installed.enabled !== skill.enabled) {
        note(`skill "${skill.name}" for "${desired.name}": ${skill.enabled ? "turn on" : "turn off"}`, "changed");
        if (options.apply) await write(`/api/bots/${enc(id!)}/skills/${enc(skill.name)}`, { method: "PATCH", body: JSON.stringify({ enabled: skill.enabled }) });
      } else note("", "unchanged");
    }
  }

  // A team file's `chief` names the coordinator of its team's group; `manages` has no counterpart.
  for (const desired of file.bots) {
    const warn = (said: string) => options.progress?.({ event: "warning", warning: `bot "${desired.name}": ${said}` });
    if (desired.chief === true && !(groups.structure && desired.team)) warn("chief not applied, since a team is led by its group's coordinator and no group is made for it");
    if (desired.manages.length) warn("manages not applied; a group above those teams, with a coordinator, covers them");
  }
  for (const desired of groups.structure ? file.bots.filter((bot) => bot.chief === true && bot.team) : []) {
    const id = botId(desired.name);
    const unit = unitOf(desired.team);
    if (id !== undefined && unit !== undefined && groups.units.find((one) => one.id === unit)?.coordinatorId === id) continue;
    if (!created.has(key(desired.name))) note(`bot "${desired.name}": coordinator of ${desired.team}`, "changed");
    if (options.apply) await write(`/api/org/units/${enc(unit!)}/coordinator`, { method: "PUT", body: JSON.stringify({ botId: id }) });
  }

  const rooms: Rec[] = (current.groups ?? []).filter((group: Rec) => !group.dm);
  for (const room of file.rooms) {
    const memberIds = room.members.map((name) => botId(name) ?? (!options.apply && created.has(key(name)) ? `new:${name}` : undefined));
    const missing = room.members.filter((_name, index) => !memberIds[index]);
    if (missing.length) throw new HeadlessError(`room "${room.name}": no bot named ${missing.map((name) => `"${name}"`).join(", ")}`, EXIT.failed);
    const ids = memberIds as string[];
    const responder = room.responder === undefined ? undefined : room.responder === "everyone" || room.responder === "mentions" ? { kind: room.responder }
      : { kind: "member", bot_id: ids[room.members.findIndex((member) => key(member) === key(room.responder))]! };
    const existing = rooms.find((group) => key(group.name) === key(room.name));
    if (!existing) {
      tally.needs.add("rooms.create");
      note(`room "${room.name}": create (${room.members.length} member${room.members.length === 1 ? "" : "s"})`, "created");
      if (options.apply) await tool("create_channel", { name: room.name, member_ids: ids,
        ...(room.brief !== undefined ? { bulletin: room.brief.trimEnd() } : {}), ...(responder ? { default_responder: responder } : {}) });
      continue;
    }
    const change: Rec = {};
    const words: string[] = [];
    if (!sameSet(existing.memberIds ?? [], ids)) { change.member_ids = ids; words.push(`members → ${room.members.join(", ")}`); }
    if (room.brief !== undefined && String(existing.bulletin ?? "").trimEnd() !== room.brief.trimEnd()) { change.bulletin = room.brief.trimEnd(); words.push("brief changed"); }
    const echo: Rec = existing.defaultResponder ?? {};
    if (responder && (echo.kind !== responder.kind || (responder.kind === "member" && echo.botId !== (responder as Rec).bot_id))) {
      change.default_responder = responder;
      words.push(`answered by ${room.responder}`);
    }
    if (!words.length) { note("", "unchanged"); continue; }
    note(`room "${room.name}": update ${words.join("; ")}`, "changed");
    if (options.apply) await tool("update_channel", { channel_id: existing.id, ...change });
  }

  // A server that deletes data tables with a bot or a room says so beside each one it would prune.
  let tables: string | undefined;
  const withTables = async () => (tables ??= (await client.json<Rec>("/api/config")).features?.dataCleanup === true ? ", with the Data tables only it could reach" : "");

  const roomNames = new Set(file.rooms.map((room) => key(room.name)));
  for (const team of file.teams) {
    const unit = unitOf(team.name);
    if (!unit) continue;
    const ofTeam = (bot: Rec) => groups.botUnit.get(bot.id) === unit;
    const listed = new Set(file.bots.flatMap((bot) => [key(bot.name), ...(bot.was ? [key(bot.was)] : [])]));
    // Its bots before this run and the file's, which have just joined it.
    const members = new Set<string>([...(current.bots ?? []).filter(ofTeam).map((bot: Rec) => bot.id),
      ...file.bots.filter((bot) => key(bot.team ?? "") === key(team.name)).flatMap((bot) => botId(bot.name) ?? [])]);
    for (const bot of (current.bots ?? []).filter((candidate: Rec) => !candidate.hidden && ofTeam(candidate) && !listed.has(key(candidate.name)))) {
      if (!options.prune || !team.prune) { note(`bot "${bot.name}": not in file (kept${team.prune ? "; --prune deletes it" : ""})`, "kept"); continue; }
      note(`bot "${bot.name}": delete (not in file)${await withTables()}`, "deleted");
      if (options.apply) await write(`/api/bots/${enc(bot.id)}`, { method: "DELETE" });
    }
    // A team's room is one made of its bots only; the group's own room is the server's.
    const ofTeamRoom = (room: Rec) => !room.defaultKind && (room.memberIds ?? []).length > 0 && (room.memberIds as string[]).every((id) => members.has(id));
    for (const group of rooms.filter((candidate) => ofTeamRoom(candidate) && !roomNames.has(key(candidate.name)))) {
      if (!options.prune || !team.prune) { note(`room "${group.name}": not in file (kept${team.prune ? "; --prune deletes it" : ""})`, "kept"); continue; }
      note(`room "${group.name}": delete (not in file)${await withTables()}`, "deleted");
      tally.needs.add("server.manage");
      if (options.apply) await write(`/api/groups/${enc(group.id)}`, { method: "DELETE" });
    }
  }
  return tally;
}

async function waitIdle(client: HeadlessClient, bot: Rec, waitMs: number): Promise<void> {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const now = ((await client.json<Rec>("/api/bots?messages=0")).bots ?? []).find((candidate: Rec) => candidate.id === bot.id);
    if (!now?.busy) return;
  }
  throw new HeadlessError(`"${bot.name}" is still working after ${describeMs(waitMs)}, so it was not changed`, EXIT.failed,
    "apply again once it is idle, or wait longer with --wait-idle 10m");
}

const summary = (tally: Tally) => `${tally.created} to create, ${tally.changed} to change, ${tally.unchanged} unchanged, ${tally.deleted} to delete`;

/** Activates the groups this run made, by the Studio's own operation (2026-12-27-88): its preview, its checks and its
 * record, in the name of `--as`. --activate is the yes to bots starting to work, and to nothing else: a preview that
 * says more goes to a person in the web app. A group left waiting undoes nothing of the apply. */
export async function activateMade(client: HeadlessClient, made: Tally["made"], person: string | undefined, progress: (event: Rec) => void): Promise<{ activated: string[]; waiting: { group: string; reason: string }[] }> {
  const activated: string[] = [], waiting: { group: string; reason: string }[] = [];
  for (const { id, name } of made) {
    try {
      if (!person) throw new Error("activating a group takes --as, the person who manages it");
      const operations = [{ op: "activate_unit", group: id }];
      const ask = (path: string, body: Rec) => client.json<Rec>(path, { method: "POST", body: JSON.stringify(body) });
      const seen = await ask("/api/studio/preview", { operations });
      progress({ event: "activation", group: name, lines: [...seen.lines, ...seen.gains.map((one: Rec) => one.text), ...seen.losses.map((one: Rec) => one.text)] });
      if (seen.hidden || seen.losses.length || seen.shown.length || seen.gains.some((one: Rec) => one.family !== "assembling")) throw new Error("activating it changes more than who starts to work, which a person decides in the web app");
      await ask("/api/studio/apply", { operations, mark: seen.mark });
      activated.push(name);
    } catch (error) {
      waiting.push({ group: name, reason: (await explain(error, client.baseUrl)).message });
    }
  }
  return { activated, waiting };
}

/** `preloaded`: the file already read (the standard input, `-`) by the operator wrapper. `guard` sees what the plan would write, before anything is. */
export async function teamApplyVerb(ctx: VerbContext, preloaded?: TeamFile, guard?: (needs: ReadonlySet<Permission>) => void, person?: string): Promise<VerbOutcome> {
  const path = ctx.positionals[0];
  if (!path) throw usageError("name the team file: dmzbot team apply FILE");
  const check = ctx.flags.check === true;
  const dryRun = ctx.flags["dry-run"] === true;
  if (check && dryRun) throw usageError("choose one of --dry-run and --check");
  const file = preloaded ?? loadTeamFile(path);
  const options = {
    prune: ctx.flags.prune === true, rotateSecrets: ctx.flags["rotate-secrets"] === true, activate: ctx.flags.activate === true, env: ctx.env, ...(person ? { person } : {}), progress: (event: Rec) => ctx.output.progress(event),
    waitIdleMs: flag(ctx.flags, "wait-idle") ? parseDuration(flag(ctx.flags, "wait-idle")!, "--wait-idle", { min: 0 }) : 120_000,
  };
  for (const warning of file.warnings) ctx.output.progress({ event: "warning", warning });
  const client = await ctx.client();
  const plan = await reconcile(client, file, { ...options, apply: false });
  const changes = plan.created + plan.changed + plan.deleted;
  guard?.(plan.needs);
  const planText = [...plan.lines, changes ? `Plan: ${summary(plan)}.` : "No changes."];
  if (!changes || dryRun || check) {
    return {
      result: { ok: !check || !changes, file: file.path, plan: plan.lines, ...countsOf(plan), applied: false, writes: 0, warnings: file.warnings },
      exitCode: check && changes ? EXIT.changes : EXIT.done, human: planText,
    };
  }
  let applied: Tally | undefined;
  try {
    applied = await reconcile(client, file, { ...options, apply: true });
  } catch (error) {
    const reported = await explain(error, client.baseUrl);
    throw new HeadlessError(`${reported.message} (stopped part way: apply the file again to carry on)`, reported.exitCode, reported.hint);
  }
  const started = options.activate ? await activateMade(client, applied.made, person, options.progress) : undefined;
  started?.waiting.push(...applied.refused.map((group) => ({ group, reason: "it was not made: that takes org.manage" })));
  return {
    result: { ok: !started?.waiting.length, file: file.path, plan: plan.lines, ...countsOf(plan), applied: true, writes: applied.writes, ...started, warnings: file.warnings },
    // The file is applied either way; a group asked to work that does not is no success for a script.
    exitCode: started?.waiting.length ? EXIT.notAllowed : EXIT.done,
    human: [...planText, `Applied: ${applied.created} created, ${applied.changed} changed, ${applied.deleted} deleted.`,
      ...(started?.activated ?? []).map((name) => `Activated: group "${name}".`),
      ...(started?.waiting ?? []).map(({ group, reason }) => `Not activated: group "${group}" (${reason})`)],
  };
}

const countsOf = (tally: Tally) => ({ created: tally.created, changed: tally.changed, unchanged: tally.unchanged, deleted: tally.deleted });

export const skillFilePath = (botDir: string, skillName: string): string => posix.join("skills", botDir, skillName, "SKILL.md");

export function botSkillDirs(botNames: string[]): string[] {
  const taken = new Set<string>();
  return botNames.map((name) => {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "bot";
    let dir = base;
    for (let n = 2; taken.has(dir); n += 1) dir = `${base}-${n}`;
    taken.add(dir);
    return dir;
  });
}

/** Keys never leave the server. */
export async function teamExportVerb(ctx: VerbContext): Promise<VerbOutcome> {
  const out = flag(ctx.flags, "out")?.trim();
  if (!out) throw usageError("--out FILE|- is required (the team file to write; - is the standard output)");
  const toStdout = out === "-";
  const wanted = ((ctx.flags.team as string[] | undefined) ?? []).map(key);
  const client = await ctx.client();
  const fleet = await client.json<Rec>("/api/bots?messages=0");
  const groups = await readGroups(client);
  const unitNamed = new Map(groups.units.map((unit) => [unit.id, unit]));
  for (const name of wanted) if (!groups.units.some((unit) => key(unit.name) === name)) throw usageError(`no team named "${name}"`);
  const inScope = (team: string | undefined) => !wanted.length || wanted.includes(key(team));
  /** A bot's team is its group. */
  const teamOf = (bot: Rec): string | undefined => unitNamed.get(groups.botUnit.get(bot.id) ?? "")?.name;
  const bots: Rec[] = (fleet.bots ?? []).filter((bot: Rec) => !bot.hidden && inScope(teamOf(bot)));
  const names = new Set<string>();
  for (const bot of bots) {
    if (names.has(key(bot.name))) throw new HeadlessError(`two bots are named "${bot.name}"; rename one before exporting`, EXIT.failed);
    names.add(key(bot.name));
  }
  const dir = toStdout ? "" : dirname(resolve(out));
  // A team file travels: a key written into a soul, a brief or a skill is taken out.
  const redacted: string[] = [];
  const clean = (text: string, where: string): string => {
    const cleaned = redactSecretsInText(text);
    if (cleaned !== text) redacted.push(where);
    return cleaned;
  };
  const teams: string[] = [];
  for (const name of bots.flatMap((bot) => (groups.botUnit.has(bot.id) ? [teamOf(bot)!] : []))) {
    if (!teams.some((team) => key(team) === key(name))) teams.push(name);
  }
  const teamEntries = await Promise.all(teams.map(async (name) => {
    const group = groups.units.find((unit) => key(unit.name) === key(name) && bots.some((bot) => groups.botUnit.get(bot.id) === unit.id));
    const brief = group ? String((await client.json<Rec>(`/api/org/units/${enc(group.id)}/context`)).text ?? "") : "";
    return { name, ...(brief.trim() ? { brief: clean(brief, `team "${name}" brief`) } : {}) };
  }));
  const skipped: string[] = [];
  let skills = 0;
  const botEntries = [];
  const skillDirs = botSkillDirs(bots.map((bot) => bot.name));
  for (const [index, bot] of bots.entries()) {
    const entry: Rec = { name: bot.name, ...(teamOf(bot) ? { team: teamOf(bot) } : {}), ...(bot.title ? { title: bot.title } : {}),
      ...(bot.description ? { description: clean(bot.description, `bot "${bot.name}" description`) } : {}) };
    if (teamOf(bot) && groups.units.find((unit) => unit.id === groups.botUnit.get(bot.id))?.coordinatorId === bot.id) entry.chief = true;
    if (bot.soul?.trim()) entry.soul = clean(bot.soul, `bot "${bot.name}" soul`);
    if (bot.modelSelection?.instanceId) {
      entry.model = `${bot.modelSelection.instanceId}/${bot.modelSelection.model}`;
      if (bot.modelSelection.effort) entry.effort = bot.modelSelection.effort;
    }
    const approval = approvalModeFor(bot);
    if (approval === "custom") skipped.push(`${bot.name}: its Custom approval level is set in the web app, not in a team file`);
    else entry.approval = approval;
    if (bot.computer) entry.computer = bot.computer;
    if (bot.cwd) entry.cwd = bot.cwd;
    if (bot.browser === false || bot.browserProfile) entry.browser = { enabled: bot.browser !== false, ...(bot.browserProfile ? { profile: bot.browserProfile } : {}) };
    if (connectionsOf(bot).length) entry.connections = connectionsOf(bot);
    if (!everyTool(bot.toolScope)) entry.tools = bot.toolScope;
    const listing: Rec[] = (await client.json<Rec>(`/api/bots/${enc(bot.id)}/skills`)).skills ?? [];
    if (listing.length && toStdout) skills += listing.length;
    else if (listing.length) entry.skills = [];
    if (!toStdout) for (const skill of listing) {
      const text = clean(String((await client.json<Rec>(`/api/bots/${enc(bot.id)}/skills/${enc(skill.name)}`)).text ?? ""), `bot "${bot.name}" skill ${skill.name}`);
      const relativePath = skillFilePath(skillDirs[index]!, skill.name);
      mkdirSync(dirname(join(dir, relativePath)), { recursive: true });
      writeFileSync(join(dir, relativePath), text);
      entry.skills.push({ file: relativePath, ...(skill.enabled ? {} : { enabled: false }) });
      skills += 1;
    }
    botEntries.push(entry);
  }
  const byId = new Map((fleet.bots ?? []).map((bot: Rec) => [bot.id, bot.name]));
  /** A room made of one group's bots is that team's. */
  const roomTeam = (room: Rec): string | undefined => {
    const units = new Set((room.memberIds ?? []).map((id: string) => groups.botUnit.get(id)));
    return units.size === 1 ? unitNamed.get(([...units][0] ?? "") as string)?.name : undefined;
  };
  const roomEntries = (fleet.groups ?? []).filter((group: Rec) => !group.dm && inScope(roomTeam(group))).map((group: Rec) => {
    const responder: Rec = group.defaultResponder ?? {};
    return {
      name: group.name, ...(roomTeam(group) ? { team: roomTeam(group) } : {}), members: (group.memberIds ?? []).map((id: string) => byId.get(id) ?? id),
      ...(String(group.bulletin ?? "").trim() ? { brief: clean(String(group.bulletin), `room "${group.name}" brief`) } : {}),
      ...(responder.kind === "everyone" || responder.kind === "mentions" ? { responder: responder.kind }
        : responder.kind === "member" && byId.has(responder.botId) ? { responder: byId.get(responder.botId) } : {}),
    };
  });
  const config = await client.json<Rec>("/api/config");
  const engines: Rec = {};
  for (const [kind, spec] of Object.entries(ENGINE_KINDS)) {
    if (config[spec.config]?.configured !== true) continue;
    const name = kind === "openai-compatible" ? "openaiCompatible" : kind;
    engines[name] = { key: { env: "SET_ME" }, ...(kind === "openai-compatible" && config.openaiCompat?.url ? { baseUrl: config.openaiCompat.url } : {}),
      ...(kind === "claude" && config.anthropic?.everyClaudeBot === false ? { everyClaudeBot: false } : {}) };
  }
  const document = { version: 1, ...(Object.keys(engines).length ? { engines } : {}), ...(teamEntries.length ? { teams: teamEntries } : {}),
    bots: botEntries, ...(roomEntries.length ? { rooms: roomEntries } : {}) };
  if (!botEntries.length) throw new HeadlessError("no bots to export", EXIT.failed);
  const serialized = /\.json$/i.test(out) && !toStdout
    ? `${JSON.stringify(document, null, 2)}\n`
    : `# Written by dmzbot team export on ${new Date().toISOString().slice(0, 10)}.\n# Engine keys are placeholders (SET_ME): set them before applying this elsewhere.\n${stringifyYaml(document, { lineWidth: 0 })}`;
  if (toStdout) {
    if (skills) ctx.io.err(`${skills} skill${skills === 1 ? " was" : "s were"} not written to the standard output: --out FILE writes them beside the file`);
    ctx.io.out(serialized.replace(/\n$/, ""));
    return { result: { ok: true, file: "-", teams: teamEntries.length, bots: botEntries.length, rooms: roomEntries.length, skills: 0, engines: Object.keys(engines), skipped, redacted },
      exitCode: EXIT.done, human: [], printed: true };
  }
  writeFileSync(resolve(out), serialized);
  return {
    result: { ok: true, file: resolve(out), teams: teamEntries.length, bots: botEntries.length, rooms: roomEntries.length, skills, engines: Object.keys(engines), skipped, redacted },
    exitCode: EXIT.done,
    human: [`Wrote ${out}: ${teamEntries.length} teams, ${botEntries.length} bots, ${roomEntries.length} rooms, ${skills} skills.`,
      ...(Object.keys(engines).length ? ["Engine keys are placeholders (SET_ME): set them before applying it elsewhere."] : []),
      ...(redacted.length ? [`A secret was taken out of: ${redacted.join(", ")} (apply leaves those as they are).`] : []),
      ...skipped.map((line) => `not exported: ${line}`)],
  };
}
