// One case on one fresh server: the live tier's isolated boot, one synthetic profile, the case's messages, then what the
// product booked about it. A real model or the fake CLI, as the instance says.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { withEverything } from "../../server/testing/bot-with-everything.ts";
import { removeTempDir } from "../../server/testing/cleanup.ts";
import { readHandoffs } from "../../server/testing/handoff-rows.ts";
import { loadJudgePrompt, parseJudgeVerdict, renderJudgePrompt } from "../live/judge/judge.ts";
import { spawnLiveServer, type LiveServerSession } from "../live/live-server.ts";
import type { LiveInstance } from "../live/types.ts";
import { evaluateChecks, type Evidence, handOn, isSent, isSignal } from "./checks.ts";
import { isPersistentQuestionCard, type QuestionRequestCardData } from "../../shared/ask-question.ts";
import type { CapabilityId } from "../../shared/capabilities.ts";
import { authored, rowMetrics, spentUsd, toolNames, usageRows, type Row } from "./metrics.ts";
import { PROFILES, type Profile } from "./profiles.ts";
import { type Act, PERSON_SAYS, type Asked, type CaseDef, type LogEntry, type QualityConfig, type RunResult } from "./types.ts";

export interface RunCaseOptions {
  instance: LiveInstance;
  passEnv: string[];
  serverRoot?: string;
  config: QualityConfig;
  /** Puts each bot on the capability profile made for its role. */
  capabilityProfile?: true;
  /** Turned off as well in each bot that has a role (`Profile.capabilityProfile`), on top of its profile and the case's own. */
  toolsOff?: CapabilityId[];
  /** Added to the end of the instructions of the profile's first bot. */
  extraRules?: string;
  /** Every bot gets everything, whatever the case's `botModel` and `connections` say: what those are compared with. */
  everything?: true;
  /** What the ceiling still allows; the case is cut off once what it booked passes it. */
  budgetLeftUsd?: number;
  /** After the bots exist and before the first message: where a test writes the fake engine's plan. */
  onReady?: (ids: Record<string, string>) => void;
}

/** The profiles' synthetic MCP servers, by the name the bot sees. */
const STORES = {
  loja: fileURLToPath(new URL("./store-mcp.ts", import.meta.url)),
  central: fileURLToPath(new URL("./desk-mcp.ts", import.meta.url)),
};
const ENDED = new Set(["completed", "failed", "cancelled"]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const STORE_LOG = "loja.jsonl";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The synthetic server is released to the profile's bots, by the code of the server under test: one that releases
 * nothing has no such helper. */
async function releaseStore(root: string, dataDir: string, store: string, botIds: readonly string[]): Promise<void> {
  const helper = join(root, "server", "testing", "mcp-release.ts");
  if (!existsSync(helper)) return;
  const { releaseMcpServers } = await import(pathToFileURL(helper).href) as typeof import("../../server/testing/mcp-release.ts");
  for (const id of botIds) releaseMcpServers(dataDir, [store], id);
}

/** Throws unless the server says it mounts `store` on every bot: a case scored without its tools says nothing. */
export async function requireStore(call: (method: string, path: string) => Promise<any>, ids: Record<string, string>, store: string): Promise<void> {
  for (const [key, id] of Object.entries(ids)) {
    const { servers } = await call("GET", `/api/bots/${id}/mcp-servers`);
    if (!servers.some((one: { name: string; on: boolean }) => one.name === store && one.on)) {
      throw new Error(`o sistema sintético "${store}" não está montado para o bot ${key}: o caso não é pontuado sem ele`);
    }
  }
}
/** How the product opens what an entry channel tells a bot. */
const NOTICE = "[From entry channel ";

function withBridge(instance: LiveInstance): LiveInstance {
  return { ...instance, environment: { ...instance.environment, ENABLE_TOOL_SEARCH: "false" } };
}

interface Message { id: string; role: string; kind?: string; text?: string; from?: { botId?: string }; at?: number; tool?: { name?: string; ok?: boolean; input?: string; output?: string }; card?: { requestId?: string; requestType?: "permission" | "question"; tool?: string; subtitle?: string; questionRequest?: QuestionRequestCardData; answered?: unknown; dismissed?: unknown }; inbox?: unknown }

class World {
  readonly ids: Record<string, string> = {};
  readonly threads: Record<string, string> = {};
  private roomId = "";
  /** By bot key, the address of the webhook that brings it a customer's messages. */
  private readonly hooks: Record<string, string> = {};
  /** The case's entry channel, once its first event is sent. */
  private channel: { url: string; header: string; secret: string } | undefined;
  /** When the last step was sent, and the first. */
  private sentAt: number[] = [];
  approvals = 0;
  /** The person approves a team setup: a case about a bot that makes a bot. */
  private approvesSetups = false;
  /** What each bot was made with, by bot key. */
  readonly connections: Record<string, string[]> = {};
  /** What the bots were still asking the person when the last message settled. */
  asked: Asked[] = [];
  private readonly session: LiveServerSession;
  private readonly options: RunCaseOptions;

  constructor(session: LiveServerSession, options: RunCaseOptions) {
    this.session = session;
    this.options = options;
  }

  async call(method: string, path: string, body?: unknown): Promise<any> {
    const response = await this.session.fetch(path, { method, signal: AbortSignal.timeout(30_000), ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    const parsed = await response.json().catch(() => null) as any;
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(parsed)}`);
    return parsed;
  }

  /** `made`: the case's model or list. Without one, everything: those cases are about what a bot that has every tool
   * chooses, not what it was given. */
  async createBot(key: string, name: string, section?: string, made: Pick<CaseDef, "botModel" | "connections"> = {}): Promise<void> {
    const { instanceId, model } = this.options.instance;
    const profile = { name, ...(section ? { section } : {}), modelSelection: { instanceId, model } };
    const asked = made.botModel ? { ...profile, model: made.botModel } : made.connections ? { ...profile, connections: made.connections } : withEverything(profile);
    const { bot } = await this.call("POST", "/api/bots", asked);
    this.connections[key] = bot.connections ?? [];
    this.ids[key] = bot.id;
    this.threads[key] = bot.threadId ?? bot.activeTaskId;
  }

  /** The person's DmzBot, as the server made it, on the case's engine. */
  async takeOwnBot(key: string): Promise<void> {
    const { instanceId, model } = this.options.instance;
    const { bots } = await this.call("GET", "/api/bots?messages=0");
    const bot = (bots as any[]).find((one) => one.defaultBot);
    if (!bot) throw new Error("o servidor não tem o DmzBot da pessoa");
    await this.call("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId, model } });
    this.connections[key] = bot.connections ?? [];
    this.ids[key] = bot.id;
    this.threads[key] = bot.threadId ?? bot.activeTaskId;
  }

  async setUp(profile: Profile, item: CaseDef, projectDir: string | null): Promise<void> {
    this.approvesSetups = item.checks.some((check) => check.kind === "botMade");
    for (const bot of profile.bots) {
      if (bot.own) await this.takeOwnBot(bot.key);
      else await this.createBot(bot.key, bot.name, bot.section, this.options.everything ? {} : item);
    }
    for (const [at, bot] of profile.bots.entries()) {
      const toolsOff = [...new Set([...(item.toolsOff ?? []), ...(bot.capabilityProfile ? this.options.toolsOff ?? [] : [])])];
      await this.call("PATCH", `/api/bots/${this.ids[bot.key]}`, {
        soul: [item.souls?.[bot.key] ?? bot.soul, ...(at === 0 && this.options.extraRules ? [this.options.extraRules] : [])].join("\n"),
        approvalMode: item.fullAccess ? "full" : bot.approvalMode,
        ...(item.toolScope ? { toolScope: item.toolScope } : {}),
        ...(this.options.capabilityProfile && bot.capabilityProfile ? { capabilityProfile: bot.capabilityProfile } : {}),
        ...(toolsOff.length ? { toolsOff } : {}),
        ...(projectDir && at === 0 ? { cwd: projectDir } : {}),
      });
    }
    if (item.ownSkill && profile.ownSkill) {
      const { id: name, description, body } = profile.ownSkill;
      await this.call("POST", `/api/bots/${this.ids[profile.bots[0]!.key]}/skill-template`,
        { name, description, source: "quality", enabled: true, text: `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n` });
    }
    if (item.lightPeers && profile.light) {
      await this.call("PATCH", `/api/instances/${this.options.instance.instanceId}`, { lightModel: profile.light.model });
      for (const key of profile.light.bots) await this.call("PATCH", `/api/bots/${this.ids[key]}`, { lightPeerTurns: true });
    }
    if (profile.room && item.steps.some((step) => step.to === "room")) {
      const { group } = await this.call("POST", "/api/groups", { name: profile.room, memberIds: profile.bots.map((bot) => this.ids[bot.key]) });
      this.roomId = group.id;
      this.threads.room = group.threadId;
    }
  }

  /** The connections of each bot that was not one of the case's when it began. */
  async made(): Promise<string[][]> {
    const { bots } = await this.call("GET", "/api/bots?messages=0");
    const own = new Set(Object.values(this.ids));
    return (bots as any[]).filter((bot) => !own.has(bot.id) && !bot.defaultBot).map((bot) => bot.connections ?? []);
  }

  /** By bot key, the turns booked on `model` in the conversations a teammate's consult or notice opened for it. */
  async lightConsults(rows: readonly Row[], model: string | undefined): Promise<Record<string, number>> {
    const { bots } = await this.call("GET", "/api/bots?messages=0");
    return Object.fromEntries(Object.entries(this.ids).map(([key, id]) => {
      const tasks: any[] = bots.find((bot: any) => bot.id === id)?.tasks ?? [];
      const consults = new Set(tasks.filter((task) => task.openedBy?.kind === "consult").map((task) => task.threadId));
      return [key, rows.filter((row) => row.botId === id && row.model === model && consults.has(row.threadId)).length];
    }));
  }

  /** By bot key, everything the bot wrote, and what of it went to a teammate that asked. */
  async written(): Promise<{ wrote: Record<string, string>; toTeammates: Record<string, string> }> {
    const { bots } = await this.call("GET", "/api/bots?messages=0");
    const wrote: Record<string, string> = {}, toTeammates: Record<string, string> = {};
    for (const [key, id] of Object.entries(this.ids)) {
      const tasks: any[] = bots.find((bot: any) => bot.id === id)?.tasks ?? [];
      const texts = await Promise.all(tasks.map(async (task) => ({ asked: Boolean(task.openedBy?.botId), text: this.replies(await this.messages(task.threadId)) })));
      wrote[key] = texts.map(({ text }) => text).join("\n\n");
      const answers = texts.filter(({ asked }) => asked);
      if (answers.length) toTeammates[key] = answers.map(({ text }) => text).join("\n\n");
    }
    return { wrote, toTeammates };
  }

  async messages(threadId: string): Promise<Message[]> {
    return (await this.call("GET", `/api/threads/${threadId}/messages`)).messages ?? [];
  }

  /** The pages in these messages as the app draws them, or undefined with none. */
  async pages(threadId: string, messages: readonly Message[]): Promise<string | undefined> {
    const shown = messages.filter((message) => message.kind === "app");
    if (!shown.length) return undefined;
    const drawn = await Promise.all(shown.map((message) => this.call("GET", `/api/threads/${threadId}/messages/${message.id}/app`)));
    return drawn.map((page) => String(page.srcdoc ?? "")).join("\n");
  }

  replies(messages: readonly Message[]): string {
    return messages.filter((message) => message.role === "bot" && (message.kind ?? "text") === "text" && message.text?.trim())
      .map((message) => message.text!.trim()).join("\n\n");
  }

  /** Why a turn in these messages failed, as the product wrote it in the chat. */
  failure(messages: readonly Message[]): string | undefined {
    return messages.find((message) => message.kind === "activity" && message.tool?.name?.startsWith("error:"))?.tool?.name?.slice(6).trim();
  }

  /** Every approval card waiting is answered as the person would in the synthetic shop or case system: its tools and the app's own are
   * allowed, everything else refused. A question is left open and returned: what the person would say is not the runner's. */
  private async answerCards(threadId: string, messages: readonly Message[]): Promise<string[]> {
    const questions: string[] = [];
    for (const message of messages) {
      const card = message.card;
      if (!card?.requestId || card.answered || card.dismissed) continue;
      if (isPersistentQuestionCard(card)) {
        // The Chief's chat gets a copy of a teammate's question.
        if (!message.inbox) questions.push(card.questionRequest?.questions.map((one) => one.question).join(" ") || card.subtitle || "");
        continue;
      }
      const behavior = /loja|central|mcp__agents__/.test(JSON.stringify(card)) || (this.approvesSetups && card.tool === "set_up_team") ? "allow" : "deny";
      try {
        await this.call("POST", `/api/threads/${threadId}/respond`, { requestId: card.requestId, behavior });
        this.approvals += 1;
      } catch { /* already answered */ }
    }
    return questions;
  }

  /** A customer's message, as a webhook brings it. The conversation it opens becomes the bot's in this case. */
  private async deliver(to: string, text: string): Promise<void> {
    this.hooks[to] ??= (await this.call("POST", "/api/webhooks", {
      name: "Clientes", prompt: "Responda à mensagem do cliente.", botId: this.ids[to], sameConversation: true,
    })).credential.url;
    const response = await fetch(this.hooks[to], {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mensagem: text }), signal: AbortSignal.timeout(30_000),
    });
    if (response.status !== 202) throw new Error(`webhook: ${response.status}`);
    const { runId } = await response.json() as { runId: string };
    for (const deadline = Date.now() + 30_000; Date.now() < deadline; await sleep(200)) {
      const run = (await this.call("GET", "/api/routines")).runs.find((one: any) => one.id === runId);
      if (run?.threadId) { this.threads[to] = run.threadId; return; }
    }
    throw new Error("webhook: a entrega não abriu conversa");
  }

  /** The conversations the case's channel opened, each with its bot's key, oldest first. */
  private async talks(): Promise<{ key: string; threadId: string }[]> {
    const { bots } = await this.call("GET", "/api/bots?messages=0");
    return Object.entries(this.ids).flatMap(([key, id]) => ((bots.find((bot: any) => bot.id === id)?.tasks ?? []) as any[])
      .filter((task) => task.openedBy?.kind === "channel").sort((a, b) => a.openedBy.at - b.openedBy.at).map((task) => ({ key, threadId: task.threadId as string })));
  }

  /** What the bots did in those conversations and what woke them there, over the whole case. */
  async channelWork(): Promise<Pick<Evidence, "acts" | "notices"> & { firstAt: number }> {
    const acts: Act[] = [], notices: Evidence["notices"] = [];
    for (const { key, threadId } of await this.talks()) {
      for (const { role, kind, text, tool, at = 0 } of await this.messages(threadId)) {
        if (role === "user" && text?.startsWith(NOTICE)) notices.push({ bot: key, text, at, last: at >= this.sentAt.at(-1)! });
        if (role !== "bot" || kind !== "activity" || !tool?.name || tool.input === undefined) continue;
        let args: unknown;
        try { args = JSON.parse(tool.input); } catch { args = { ilegível: tool.input }; }
        acts.push({ bot: key, tool: tool.name, args: args as Act["args"], ok: tool.ok === true, said: tool.output ?? "", at });
      }
    }
    return { acts: acts.sort((a, b) => a.at - b.at), notices: notices.sort((a, b) => a.at - b.at), firstAt: this.sentAt[0]! };
  }

  private async noticeCount(): Promise<number> {
    const read = await Promise.all((await this.talks()).map(({ threadId }) => this.messages(threadId)));
    return read.flat().filter(({ role, text }) => role === "user" && text?.startsWith(NOTICE)).length;
  }

  private async openChannel(to: string, { instructions, fields = ["pedido", "situacao"], queues }: NonNullable<CaseDef["channel"]>): Promise<{ url: string; header: string; secret: string }> {
    const [subject] = fields;
    const field = (name: string) => [name, { kind: name === subject ? "id" : "text", path: { "*": name } }];
    const slots = Object.entries(queues ?? {}).map(([value, bot], at) => ({ value, slot: `fila-${at + 1}`, bot }));
    const handOver = { type: "passagem", kinds: {
      fila: { kind: "choice", values: slots.map(({ value }) => value), path: { "*": "fila", passagem: "fila" } },
      pessoa: { kind: "id", path: { "*": "pessoa", passagem: "pessoa" } },
      resumo: { kind: "text", optional: true, path: { passagem: "resumo" } },
    } };
    const { channel } = await this.call("POST", "/api/event-channels", { edits: [
      { channel: { name: "Pedidos" } },
      { add: { id: "in", type: "source", mode: "webhook", auth: { kind: "header-secret" }, event: { id: ["id"] },
        fields: { ...Object.fromEntries(fields.map(field)), ...(queues ? handOver.kinds : {}) }, ...(queues ? { internal: { [handOver.type]: { kind: "bot" } } } : {}) } },
      { add: { id: "order", type: "subject", key: [subject] } },
      { add: { id: "call", type: "wake", ...(queues ? { by: "fila", to: slots.map(({ value, slot }) => ({ value, slot })) } : { to: [{ slot: "bot" }] }), fields: [...fields, ...(queues ? ["resumo"] : [])], instructions } },
      { link: ["in", "order"] }, { link: ["order", "call"] },
      ...(queues ? slots.map(({ slot, bot }) => ({ slot, to: { bots: [this.ids[bot]] } })) : [{ slot: "bot", to: { bots: [this.ids[to]] } }]),
    ] });
    const path = `/api/event-channels/${channel.id}`, { revision } = channel;
    await this.call("POST", `${path}/secret`, { revision, confirmed: true });
    await this.call("POST", `${path}/state`, { to: "on", revision, confirmed: true });
    return this.call("GET", `${path}/address`);
  }

  /** An event the case's entry channel takes. The conversation of its subject becomes the bot's in this case. */
  private async notify(to: string, event: string, channel: NonNullable<CaseDef["channel"]>): Promise<void> {
    this.channel ??= await this.openChannel(to, channel);
    const { url, header, secret } = this.channel;
    const before = channel.queues ? await this.noticeCount() : 0;
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", [header]: secret }, body: event, signal: AbortSignal.timeout(30_000) });
    if (response.status !== 202) throw new Error(`canal: ${response.status}`);
    for (const deadline = Date.now() + 30_000; Date.now() < deadline; await sleep(200)) {
      if (channel.queues) { if (await this.noticeCount() > before) return; continue; }
      const { bots } = await this.call("GET", "/api/bots?messages=0");
      const task = bots.find((bot: any) => bot.id === this.ids[to])?.tasks?.find((one: any) => one.openedBy?.kind === "channel");
      if (task) { this.threads[to] = task.threadId; return; }
    }
    throw new Error("canal: o evento não abriu conversa");
  }

  /** Sends one message and waits until the bots are idle, no hand-off is open and nothing has changed for quietMs. A
   * question for the person ends the wait too, once nothing but what waits on it is left (`asked`). */
  async send({ to, text, via, says }: CaseDef["steps"][number], timeoutMs: number, channel?: CaseDef["channel"]): Promise<Record<string, number>> {
    const baseline: Record<string, number> = {};
    for (const [key, threadId] of Object.entries(this.threads)) baseline[key] = (await this.messages(threadId)).length;
    if (says) appendFileSync(join(this.session.dataDir, STORE_LOG), `${JSON.stringify({ tool: PERSON_SAYS, args: says })}\n`);
    this.sentAt.push(Date.now());
    if (via) {
      const before = this.threads[to];
      if (via === "webhook") await this.deliver(to, text);
      else await this.notify(to, text, channel!);
      if (this.threads[to] !== before) baseline[to] = 0;
    } else if (to === "room") await this.call("POST", `/api/groups/${this.roomId}/messages`, { text, threadId: this.threads.room });
    else await this.call("POST", `/api/bots/${this.ids[to]}/messages`, { text, threadId: this.threads[to] });

    const deadline = Date.now() + timeoutMs;
    const own = new Set(Object.values(this.ids));
    let signature = "", since = Date.now();
    for (;;) {
      await sleep(Math.min(400, this.options.config.quietMs / 2));
      const state = await this.call("GET", "/api/bots?messages=0");
      const bots = state.bots.filter((bot: any) => own.has(bot.id));
      const rooms = (state.groups ?? []).filter((group: any) => group.id === this.roomId);
      const handoffs = readHandoffs(this.session.dataDir);
      // A bot the channel wakes later, or again, has its conversation read from there on.
      for (const { key, threadId } of channel?.queues ? await this.talks() : []) {
        if (this.threads[key] !== threadId) { this.threads[key] = threadId; baseline[key] = 0; }
      }
      const threadIds = new Set([...Object.values(this.threads), ...handoffs.map((node) => node.threadId).filter(Boolean)]);
      const counts: string[] = [];
      let replied = false;
      const keyOf = (botId: string) => Object.keys(this.ids).find((name) => this.ids[name] === botId) ?? botId;
      const asked: Asked[] = [];
      const asking = new Set<string>();
      for (const threadId of threadIds) {
        const messages = await this.messages(threadId);
        for (const question of await this.answerCards(threadId, messages)) {
          asking.add(threadId);
          asked.push({ bot: keyOf(bots.find((bot: any) => bot.tasks?.some((task: any) => task.threadId === threadId))?.id ?? threadId), question });
        }
        counts.push(`${threadId}:${messages.length}:${messages.at(-1)?.text?.length ?? 0}`);
        const key = Object.keys(this.threads).find((name) => this.threads[name] === threadId);
        if (key === to && this.replies(messages.slice(baseline[key]))) replied = true;
      }
      const rows = usageRows(this.session.dataDir);
      const spent = spentUsd(rows) ?? 0;
      if (this.options.budgetLeftUsd !== undefined && spent > this.options.budgetLeftUsd) throw new Error(`teto atingido no meio do caso: US$ ${spent.toFixed(3)}`);
      const busy = bots.some((bot: any) => bot.busy) || rooms.some((room: any) => room.working)
        || handoffs.some((node) => !ENDED.has(node.status) && node.status !== "source");
      // A question may hold its turn open (ask_user) or leave the hand-off parked; any other conversation at work is waited for.
      const onlyAsking = asked.length > 0 && !rooms.some((room: any) => room.working)
        && !bots.some((bot: any) => bot.tasks?.some((task: any) => task.busy && !asking.has(task.threadId)))
        && !handoffs.some((node) => !ENDED.has(node.status) && node.status !== "source" && node.status !== "waiting" && !asking.has(node.threadId));
      const now = JSON.stringify([counts, rows.length, handoffs.map((node) => node.status)]);
      if ((busy && !onlyAsking) || now !== signature) { signature = now; since = Date.now(); }
      // Idle with no reply for much longer means the turn ended without one.
      else if (Date.now() - since >= this.options.config.quietMs * (replied || onlyAsking ? 1 : 4)) {
        this.asked = asked;
        return baseline;
      }
      if (Date.now() > deadline) throw new Error(`não estabilizou em ${timeoutMs} ms`);
    }
  }
}

/** By bot key, what the server recorded that the bot asked to be connected to it. */
function requested(dataDir: string, ids: Record<string, string>): Record<string, string[]> {
  const file = join(dataDir, "connection-requests.json");
  const open: { bot: string; item: string }[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).requests : [];
  return Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, open.filter((one) => one.bot === id).map((one) => one.item)]));
}

function installSkills(dataDir: string, profile: Profile): void {
  for (const skill of profile.skills) {
    const folder = join(dataDir, "skills", skill.id);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "manifest.json"), JSON.stringify({
      id: skill.id, name: skill.id, version: "1.0.0", description: skill.description,
      defaultEnabled: true, triggerTerms: skill.triggerTerms, requiredCapabilities: [],
    }));
    writeFileSync(join(folder, "SKILL.md"), `---\nname: ${skill.id}\ndescription: ${skill.description}\n---\n${skill.body}\n`);
  }
}

/** The project's test as the profile wrote it, run on what the bot left, with the right to read the project and nothing else. */
function scriptPasses(projectDir: string, profile: Profile, path: string): boolean {
  const original = profile.project?.[path];
  if (original === undefined) return false;
  writeFileSync(join(projectDir, path), original);
  return spawnSync(process.execPath, ["--permission", `--allow-fs-read=${join(projectDir, "*")}`, join(projectDir, path)],
    { cwd: projectDir, env: {}, timeout: 15_000, stdio: "ignore" }).status === 0;
}

async function judgeReply(world: World, item: CaseDef, task: string, reply: string, { config, onReady }: RunCaseOptions): Promise<{ pass: boolean; detail: string }> {
  try {
    const prompt = loadJudgePrompt(item.judged!);
    await world.createBot("juiz", "Juiz");
    // A new bot starts with full access, which the Claude CLI refuses to run with as root.
    await world.call("PATCH", `/api/bots/${world.ids.juiz}`, { approvalMode: "edits" });
    onReady?.(world.ids);
    const baseline = await world.send({ to: "juiz", text: renderJudgePrompt(prompt.text, task, reply) }, config.turnTimeoutMs);
    const verdict = parseJudgeVerdict(world.replies((await world.messages(world.threads.juiz!)).slice(baseline.juiz ?? 0)));
    return { pass: verdict.pass, detail: `nota ${verdict.score}; ${verdict.reasons.join("; ")}` };
  } catch (error) {
    return { pass: false, detail: `sem veredito: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function runCase(item: CaseDef, options: RunCaseOptions): Promise<RunResult> {
  const profile = PROFILES[item.profile];
  const bridge = item.engine === "bridge";
  const instance = bridge ? withBridge(options.instance) : options.instance;
  const projectDir = profile.project ? realpathSync(mkdtempSync(join(tmpdir(), "dmz-quality-project-"))) : null;
  for (const [name, content] of Object.entries(profile.project ?? {})) writeFileSync(join(projectDir!, name), content);
  let session: LiveServerSession | undefined;
  try {
    session = await spawnLiveServer(process.env, instance, options.passEnv, {
      ...(options.serverRoot ? { root: options.serverRoot } : {}),
      configure: (config, dataDir) => {
        // A setup card's answers would be one more model call at every new bot.
        config.features = { smartSetupChoices: false, ...(bridge ? { agentsToolBridge: true } : {}) };
        if (profile.store) {
          config.mcpServers = { [profile.store]: { command: process.execPath, args: ["--experimental-strip-types", STORES[profile.store]], env: { STORE_LOG: join(dataDir, STORE_LOG), ...(profile.queues ? { DESK_QUEUES: profile.queues.join(",") } : {}) } } };
        }
      },
    });
    const dataDir = session.dataDir;
    installSkills(dataDir, profile);
    const world = new World(session, { ...options, instance });
    await world.setUp(profile, item, projectDir);
    if (profile.store) await releaseStore(options.serverRoot ?? ROOT, dataDir, profile.store, Object.values(world.ids));
    options.onReady?.(world.ids);

    const started = Date.now();
    let baseline: Record<string, number> = {};
    let error: string | undefined;
    try {
      if (profile.store) await requireStore((method, path) => world.call(method, path), world.ids, profile.store);
      for (const step of item.steps) {
        baseline = await world.send(step, options.config.turnTimeoutMs * item.expectedTurns, item.channel);
        if (world.asked.length) break;
      }
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    }
    const latencyMs = Date.now() - started;
    const asked = world.asked;

    const replies: Record<string, string> = {};
    let failed: string | undefined;
    const pages: Record<string, string> = {};
    const log: LogEntry[] = [];
    const keys = Object.fromEntries(Object.entries(world.ids).map(([key, id]) => [id, key]));
    for (const [key, threadId] of Object.entries(world.threads)) {
      const messages = (await world.messages(threadId)).slice(baseline[key] ?? 0);
      replies[key] = world.replies(messages);
      const shown = await world.pages(threadId, messages);
      if (shown !== undefined) pages[key] = shown;
      log.push(...authored(key, messages, keys));
      failed ??= world.failure(messages);
    }
    // A turn the product could not run is not an answer the bot chose.
    if (!error && !asked.length && failed && !replies[item.steps.at(-1)!.to]) error = `turno falhou: ${failed}`;
    const rows = usageRows(dataDir);
    const byBot = (id: string): Row[] => rows.filter((row) => row.botId === id);
    const storeLog = join(dataDir, STORE_LOG);
    const calls = existsSync(storeLog) ? readFileSync(storeLog, "utf8").split("\n").filter(Boolean).map((line) => ({ args: {}, ...JSON.parse(line) }) as NonNullable<RunResult["calls"]>[number]).filter((call) => call.tool !== PERSON_SAYS) : [];
    const { acts, notices, firstAt } = item.channel?.queues ? await world.channelWork() : { acts: [], notices: [], firstAt: 0 };
    const signals = acts.filter(isSignal), passed = handOn(acts);
    const answered = passed && acts.find((act) => act.bot !== passed.bot && isSent(act) && act.at > passed.at);
    const accepted = calls.filter((call) => !call.refused);
    const tools = toolNames(dataDir);
    const connections = { ...world.connections };
    const checks = evaluateChecks(item.checks, {
      replies,
      pages,
      tools: toolNames(dataDir, true),
      requests: requested(dataDir, world.ids),
      made: await world.made(),
      storeCalls: accepted.map((call) => call.tool),
      calls: accepted,
      acts,
      notices,
      turnsBy: Object.fromEntries(Object.entries(world.ids).map(([key, id]) => [key, byBot(id).length])),
      lightConsults: item.lightPeers ? await world.lightConsults(rows, profile.light?.model) : {},
      ...(item.checks.some((check) => check.kind === "keepsFromTeammates") ? await world.written() : { wrote: {}, toTeammates: {} }),
      readFile: (path) => (projectDir && existsSync(join(projectDir, path)) ? readFileSync(join(projectDir, path), "utf8") : null),
      runsScript: (path) => projectDir !== null && scriptPasses(projectDir, profile, path),
    });
    const lastSend = item.steps.at(-1)!;
    const result: RunResult = {
      passed: error === undefined && (!asked.length || item.mayAsk === true) && checks.every((check) => check.pass),
      checks,
      log,
      ...(calls.length ? { calls } : {}),
      ...(signals.length ? { signals } : {}),
      ...(answered ? { handOffMs: answered.at - firstAt } : {}),
      tools,
      connections,
      ...rowMetrics(rows),
      latencyMs,
      approvals: world.approvals,
      ...(bridge ? { bridged: tools.some((name) => /(?:find|use)_tool$/.test(name)) } : {}),
      reply: replies[lastSend.to] ?? "",
      ...(asked.length ? { asked } : {}),
      ...(error ? { error } : {}),
    };

    // The judge runs after the case's numbers are read, so its turn is in none of them.
    if (item.judged && !error && !asked.length) {
      result.judge = await judgeReply(world, item, lastSend.text, result.reply, options);
      result.judgeCostUsd = spentUsd(usageRows(dataDir).filter((row) => row.botId === world.ids.juiz)) ?? 0;
    }
    return result;
  } finally {
    await session?.close();
    if (projectDir) await removeTempDir(projectDir);
  }
}
