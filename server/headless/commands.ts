// `--json` prints a tool's result unchanged; plain output is a line per item.
import type { BotCreateResponse } from "../../shared/wire.ts";
import { EXIT, flag, HeadlessError, parseCount, parseDuration, requiredFlag, usageError } from "./args.ts";
import { conversationFor, conversationTitle, newSendId, readMessage, resolveTarget, type Target, type VerbContext, type VerbOutcome } from "./context.ts";
import { serverWords, type HeadlessClient } from "./client.ts";
import { groupNames } from "./fleet.ts";
import { groupNamed, type Group } from "./team-groups.ts";
import { oneLine, shortId } from "./output.ts";
import { describeSession, sessionPerson } from "./whoami.ts";
import { stopConversation } from "./run.ts";

type Rec = Record<string, any>;

const dryRun = (ctx: VerbContext, tool: string, args: Rec, extra: Rec = {}): VerbOutcome | undefined =>
  ctx.flags["dry-run"] === true
    ? { result: { ok: true, dryRun: true, command: ctx.verb, tool, arguments: args, ...extra }, exitCode: EXIT.done,
      human: [`Would ${extra.newConversation ? `start a new conversation, "${extra.newConversation.title}", then ` : ""}call ${tool} with ${JSON.stringify(args)}${extra.tree ? ", then stop every teammate still working on it" : ""}. Nothing was sent.`] }
    : undefined;

const targetArgs = (target: Target): Rec => ({ [`${target.type}_id`]: target.id, ...(target.taskId ? { task_id: target.taskId } : {}) });

const DAY = 24 * 3_600_000;

async function doctorOnce(ctx: VerbContext): Promise<VerbOutcome> {
  const client = await ctx.client();
  // A shared server lets a local caller without a session count its engines, not list them: in the server's container
  // (`docker compose exec dmz dmzbot doctor`, as deploy/update.sh runs it) that count is the answer.
  const counted = (refusal: unknown) => [401, 403].includes((refusal as { status?: number })?.status ?? 0)
    ? client.json<Rec>("/api/health/engines").then((answer) => ({ counted: Number(answer?.engines) || 0 }), () => Promise.reject(refusal))
    : Promise.reject(refusal);
  const [rawHealth, models] = await Promise.all([client.tool("get_system_health", {}), client.tool("list_available_models", {}).catch(counted)]);
  const health = { ...rawHealth, endpoint: client.baseUrl };
  const instances: Rec[] = Array.isArray(models?.instances) ? models.instances : [];
  const availableEngines = instances.filter((instance) => instance.snapshot?.state === "available").map((instance) => instance.instanceId);
  const availableCount = typeof models?.counted === "number" ? models.counted : availableEngines.length;
  const quietly = <T>(read: Promise<T>) => read.catch(() => null);
  const [server, session, config] = await Promise.all([
    quietly(client.json<Rec>("/.well-known/dmzbot/environment")),
    quietly(client.json<Rec>("/api/auth/session")),
    quietly(client.json<Rec>("/api/config")),
  ]);
  const problems: string[] = [];
  const warnings: string[] = [];
  const isDmz = health.app === "dmzbot";
  if (!isDmz) problems.push(`${client.baseUrl} answered, but it is not DmzBot`);
  if (isDmz && !availableCount) problems.push("no engine is available: set one up with `dmzbot engine set KIND --key-env VAR`");
  if (session?.kind === "session" && typeof session.expiresAt === "number" && session.expiresAt - Date.now() < 14 * DAY) {
    const days = Math.max(0, Math.floor((session.expiresAt - Date.now()) / DAY));
    warnings.push(`this token expires in ${days} day${days === 1 ? "" : "s"}: create another on the screen Your account (Sua conta), under Script tokens (Tokens de script)`);
  }
  const browser = config?.browserEngine ?? null;
  if (browser && browser.kind !== "engine") warnings.push(`bots have no built-in browser here: ${browser.reason ?? "not installed"}${browser.installable ? " (install it with `dmzbot browser install`)" : ""}`);
  const ok = isDmz && availableCount > 0;
  const described = session?.kind === "session" ? describeSession(session) : null;
  const who = described ? `${described.who}, ${described.token}` : "unknown";
  return {
    result: {
      ok, health, availableEngines, availableEngineCount: availableCount, instances,
      server: server ? { version: server.version, label: server.label, environmentId: server.environmentId, capabilities: server.capabilities } : null,
      session: session ? { kind: session.kind, ...(session.label !== undefined ? { label: session.label } : {}), ...sessionPerson(session),
        ...(session.expiresAt !== undefined ? { expiresAt: session.expiresAt } : {}), ...(session.trust ? { trust: session.trust } : {}) } : null,
      browser, problems, warnings,
    },
    exitCode: ok ? EXIT.done : isDmz ? EXIT.failed : EXIT.unreachable,
    human: [
      `${server ? `DmzBot ${server.version} ("${server.label}")` : "DmzBot"} at ${client.baseUrl}: ${ok ? "ready" : "not ready"}`,
      `You are: ${who}`,
      `Engines available: ${availableEngines.length ? availableEngines.join(", ") : availableCount ? `${availableCount} (which ones needs a token)` : "none"}`,
      ...(browser ? [`Bots' browser: ${browser.kind === "engine" ? `installed${browser.version ? ` (${browser.version})` : ""}` : "not available"}`] : []),
      ...problems.map((line) => `problem: ${line}`),
      ...warnings.map((line) => `warning: ${line}`),
    ],
  };
}

export async function doctor(ctx: VerbContext): Promise<VerbOutcome> {
  if (ctx.flags.host === true) {
    if (flag(ctx.flags, "wait") !== undefined || flag(ctx.flags, "url") !== undefined) throw usageError("doctor --host checks this machine: drop --wait and --url");
    if (ctx.flags.data === true || ctx.flags.fix === true) throw usageError("doctor --host and doctor --data are two runs");
    return (await import("./host-doctor.ts")).hostDoctor(ctx);
  }
  if (ctx.flags.data === true || ctx.flags.fix === true) {
    if (["wait", "url", "port", "token-file", "domain"].some((name) => flag(ctx.flags, name) !== undefined)) throw usageError("doctor --data checks this computer's data folder: drop --wait, --url, --port, --token-file and --domain");
    return (await import("../doctor/command.ts")).dataDoctor(ctx);
  }
  if (flag(ctx.flags, "data-dir") !== undefined || flag(ctx.flags, "domain") !== undefined) throw usageError("--data-dir goes with doctor --host or doctor --data, --domain with doctor --host");
  const raw = flag(ctx.flags, "wait");
  const deadline = Date.now() + (raw ? parseDuration(raw, "--wait") : 0);
  for (;;) {
    let outcome: VerbOutcome;
    try {
      outcome = await doctorOnce(ctx);
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      outcome = { result: { ok: false }, exitCode: EXIT.unreachable, human: [] };
    }
    if (outcome.exitCode === EXIT.done || Date.now() >= deadline) return outcome;
    ctx.output.progress({ event: "doctor", ready: false, problems: (outcome.result as Rec).problems ?? ["the server did not answer"] });
    await new Promise((resolve) => setTimeout(resolve, Math.min(1_000, Math.max(0, deadline - Date.now()))));
  }
}

export async function list(ctx: VerbContext): Promise<VerbOutcome> {
  const bots = ctx.verb === "bots" || ctx.verb === "bots list";
  const tool = bots ? "list_bots" : ctx.verb === "channels" ? "list_channels" : "list_available_models";
  const result = await (await ctx.client()).tool(tool, {});
  const groupOf = bots ? await groupNames(await ctx.client()) : () => undefined;
  const human = bots
    ? (result.bots as Rec[]).map((bot) => `${bot.name}${bot.title ? ` — ${bot.title}` : ""} · ${groupOf(bot.id) ? `group ${groupOf(bot.id)}` : "no group"} · ${bot.activity === "waiting-on-you" ? "waiting on you" : bot.busy ? "working" : bot.waitingForTeammates ? "waiting on teammates" : "idle"} · id ${bot.id}`)
    : ctx.verb === "channels"
      ? (result.channels as Rec[]).map((room) => `${room.name} · ${room.memberIds?.length ?? 0} members · ${room.working ? "working" : "idle"} · id ${room.id}`)
      : (result.instances as Rec[]).map((instance) => `${instance.instanceId} · ${instance.snapshot?.state ?? "unknown"}${instance.models?.default ? ` · default ${instance.models.default}` : ""}${Array.isArray(instance.models?.options) ? ` · ${instance.models.options.length} models` : ""}`);
  return { result, exitCode: EXIT.done, human: human.length ? human : [`No ${ctx.verb === "models" ? "engines" : bots ? "bots" : ctx.verb} yet.`] };
}

export async function messages(ctx: VerbContext): Promise<VerbOutcome> {
  const target = await resolveTarget(ctx, ctx.positionals[0]);
  const limit = parseCount(flag(ctx.flags, "limit"), "--limit", 30, 200);
  const result = await (await ctx.client()).tool(target.type === "bot" ? "get_bot_messages" : "get_channel_messages", { ...targetArgs(target), limit });
  const human = (result.messages as Rec[] ?? []).map((message) => {
    const who = message.role === "user" ? "you" : message.from?.name ?? target.name ?? "bot";
    const what = message.kind === "text" ? oneLine(message.text ?? "", 400)
      : message.kind === "activity" ? `[${message.tool?.name ?? "activity"}${message.tool?.ok === false ? ", failed" : ""}]`
      : message.card ? `[card: ${message.card.title}${message.card.answered ? ` — ${message.card.answered}` : ""}]` : `[${message.kind}]`;
    return `${who}: ${what}`;
  });
  return { result, exitCode: EXIT.done, human: human.length ? human : ["No messages yet."] };
}

export async function send(ctx: VerbContext): Promise<VerbOutcome> {
  const channelOnly = ctx.verb === "send-channel";
  const named = Boolean(flag(ctx.flags, "bot") ?? flag(ctx.flags, "channel") ?? flag(ctx.flags, "thread"));
  const [first, second] = ctx.positionals;
  const text = await readMessage(ctx, named ? first : second);
  const task = flag(ctx.flags, "task")?.trim();
  const opened = task === "new" || task === "current" ? task : undefined;
  if (flag(ctx.flags, "title") !== undefined && opened !== "new") throw usageError("--title names a new conversation: add --task new");
  const target = await resolveTarget(opened ? { ...ctx, flags: { ...ctx.flags, task: undefined } } : ctx, named ? undefined : first, channelOnly ? "channel" : "any");
  const tool = target.type === "bot" ? "send_bot_message" : "send_channel_message";
  const title = opened === "new" && !target.taskId ? conversationTitle(ctx, text) : undefined;
  const current = opened === "current" && !target.taskId ? await conversationFor(await ctx.client(), target, "current") : undefined;
  const requestedSendId = flag(ctx.flags, "send-id");
  const args = { ...targetArgs(current ? { ...target, taskId: current } : target), text, send_id: requestedSendId ?? newSendId() };
  const preview = dryRun(ctx, tool, args, title !== undefined ? { newConversation: { title } } : {});
  if (preview) return preview;
  const client = await ctx.client();
  const sent = await client.tool(tool, title !== undefined ? { ...args, task_id: await conversationFor(client, target, "new", title, requestedSendId) } : args);
  // The stored message's server time: a wait from it still sees a turn that ended before the wait began.
  const since = typeof sent.at === "number" ? sent.at : undefined;
  const result = { ...sent, ...(since !== undefined ? { since } : {}), ...(title !== undefined ? { newConversation: { title } } : {}) };
  return {
    result, exitCode: EXIT.done,
    human: [`Sent to ${target.name ?? target.id} ${title !== undefined ? `in a new conversation, "${title}", ` : ""}(thread ${result.taskId})${result.queued ? "; it waits until the turn running there ends" : ""}.`,
      `Follow it with: dmzbot wait --thread ${result.taskId}${since !== undefined ? ` --since ${since}` : ""}`],
  };
}

export async function interrupt(ctx: VerbContext): Promise<VerbOutcome> {
  const tree = ctx.flags.tree === true;
  const target = await resolveTarget(ctx, ctx.positionals[0]);
  const args = interruptArgs(target);
  const preview = dryRun(ctx, "interrupt_conversation", args, tree ? { tree } : {});
  if (preview) return preview;
  const { result, stopped } = await stopConversation(await ctx.client(), target, tree);
  return {
    result: tree ? { ...result, teammates: stopped } : result, exitCode: EXIT.done,
    human: [`Stopped ${target.name ?? target.id}'s turn in thread ${result.taskId}.`,
      ...(tree ? [stopped.length ? `Also stopped ${stopped.length} teammate task${stopped.length === 1 ? "" : "s"}: ${stopped.map((node) => node.botName).join(", ")}.` : "No teammate was still working on it."] : [])],
  };
}

const interruptArgs = (target: Target): Rec => ({ target_type: target.type, target_id: target.id, ...(target.taskId ? { task_id: target.taskId } : {}) });

function modelArgs(ctx: VerbContext, required: boolean): Rec {
  const model = flag(ctx.flags, "model")?.trim();
  const instance = flag(ctx.flags, "instance")?.trim();
  const effort = flag(ctx.flags, "effort")?.trim();
  if (!model) {
    if (instance || effort || required) throw usageError("--model is required (INSTANCE/MODEL, such as claude/claude-sonnet-5-5)", "dmzbot models lists them");
    return {};
  }
  let instanceId = instance;
  let modelId = model;
  if (!instanceId) {
    const slash = model.indexOf("/");
    if (slash <= 0 || slash === model.length - 1) throw usageError("--model must be INSTANCE/MODEL, such as claude/claude-sonnet-5-5", "dmzbot models lists them");
    instanceId = model.slice(0, slash);
    modelId = model.slice(slash + 1);
  }
  return { instance_id: instanceId, model: modelId, ...(effort ? { effort } : {}) };
}

const GROUP_HINT = "put it in a group on the Groups page, or create bots in groups in bulk with `dmzbot team apply FILE --as EMAIL` inside the server container";

/** The group `--team` names, refused before anything is made when there is none or this sign-in may not move a bot
 * into it: the gains preview asks exactly what the move will. */
async function groupToJoin(client: HeadlessClient, team: string): Promise<Group> {
  const asked = async <T>(path: string): Promise<T> => {
    try {
      return await client.json<T>(path);
    } catch (error) {
      if ((error as { status?: unknown }).status === 403) throw usageError("this sign-in cannot put a bot in a group", GROUP_HINT);
      throw error;
    }
  };
  const group = groupNamed({ units: (await asked<{ units?: Group[] }>("/api/org")).units ?? [] }, team);
  if (!group) throw new HeadlessError(`no group named "${team}"`, EXIT.notFound, "a group is made on the Groups page");
  await asked(`/api/org/units/${encodeURIComponent(group.id)}/gains`);
  return group;
}

export type Missing = NonNullable<BotCreateResponse["missing"]>;
export const whomToAsk = (missing: Missing): string => missing.map(({ item, who }) => `${item} (${who === "manages-bot" ? "ask who manages the bot" : `it takes ${who}`})`).join(", ");
const notConnected = (missing?: Missing): string[] => (missing?.length ? [`Not connected: ${whomToAsk(missing)}.`] : []);

export async function newBot(ctx: VerbContext): Promise<VerbOutcome> {
  const name = (flag(ctx.flags, "name") ?? ctx.positionals[0])?.trim();
  if (!name) throw usageError("--name is required (the new bot's name)");
  const team = flag(ctx.flags, "team")?.trim();
  const title = flag(ctx.flags, "title");
  const listed = flag(ctx.flags, "connect"), connections = listed?.split(",").map((item) => item.trim()).filter(Boolean);
  if (connections && !connections.length) throw usageError("--connect must name what to connect, separated by commas");
  const client = await ctx.client();
  const group = team ? await groupToJoin(client, team) : undefined;
  const result = await client.tool("create_bot", { name, ...(title ? { title } : {}), ...(connections ? { connections } : {}), ...modelArgs(ctx, false) });
  if (group) {
    try {
      await client.json(`/api/bots/${encodeURIComponent(result.bot.id)}/unit`, { method: "PUT", body: JSON.stringify({ unitId: group.id }) });
    } catch (error) {
      throw new HeadlessError(`${result.bot.name} was made (id ${result.bot.id}) and is in no group: ${serverWords(String((error as Error).message))}`, EXIT.failed, GROUP_HINT);
    }
  }
  return { result, exitCode: EXIT.done, human: [`Created ${result.bot.name}${group ? ` in the group ${group.name}` : ""} (id ${result.bot.id}).`, ...notConnected(result.missing)] };
}

export async function newChannel(ctx: VerbContext): Promise<VerbOutcome> {
  const name = (flag(ctx.flags, "name") ?? ctx.positionals[0])?.trim();
  if (!name) throw usageError("--name is required (the new room's name)");
  const wanted = requiredFlag(ctx.flags, "members").split(",").map((member) => member.trim()).filter(Boolean);
  if (!wanted.length || new Set(wanted).size !== wanted.length) throw usageError("--members must contain unique comma-separated bot names or ids");
  const client = await ctx.client();
  const bots: Rec[] = (await client.json<Rec>("/api/bots?messages=0")).bots ?? [];
  const memberIds = wanted.map((member) => {
    const found = bots.filter((bot) => bot.id === member);
    const byName = found.length ? found : bots.filter((bot) => String(bot.name).trim().toLowerCase() === member.toLowerCase());
    if (byName.length !== 1) throw usageError(byName.length ? `"${member}" names ${byName.length} bots: use their ids` : `no bot named "${member}"`, "dmzbot bots lists them");
    return byName[0]!.id as string;
  });
  const result = await client.tool("create_channel", { name, member_ids: memberIds });
  return { result, exitCode: EXIT.done, human: [`Created room ${result.channel.name} with ${memberIds.length} members (id ${result.channel.id}).`] };
}

export async function setModel(ctx: VerbContext): Promise<VerbOutcome> {
  const selection = modelArgs(ctx, true);
  const target = await resolveTarget(ctx, ctx.positionals[0], "bot");
  const args = { bot_id: target.id, ...(target.taskId ? { task_id: target.taskId } : {}), ...selection };
  const preview = dryRun(ctx, "set_bot_model", args);
  if (preview) return preview;
  const result = await (await ctx.client()).tool("set_bot_model", args);
  return { result, exitCode: EXIT.done, human: [`${target.name ?? target.id} now runs on ${selection.instance_id}/${selection.model}${target.taskId ? ` in thread ${shortId(target.taskId)}` : ""}.`] };
}

export async function edit(ctx: VerbContext): Promise<VerbOutcome> {
  const named = Boolean(flag(ctx.flags, "bot") ?? flag(ctx.flags, "channel") ?? flag(ctx.flags, "thread"));
  const [first, second] = ctx.positionals;
  if (named && second !== undefined) throw usageError("edit with a named target takes at most one message argument",
    "dmzbot edit --thread ID --message ID TEXT, or edit BOT --message ID TEXT");
  if (!named && !first) throw usageError("a bot is required", "dmzbot edit BOT --message ID TEXT, or --bot ID or --thread ID");
  const messageId = requiredFlag(ctx.flags, "message");
  const text = await readMessage(ctx, named ? first : second);
  const resolved = await resolveTarget(ctx, named ? undefined : first, "bot");
  const args = { bot_id: resolved.id, message_id: messageId, text, ...(resolved.taskId ? { task_id: resolved.taskId } : {}) };
  const preview = dryRun(ctx, "edit_bot_message", args);
  if (preview) return preview;
  const result = await (await ctx.client()).tool("edit_bot_message", args);
  return { result, exitCode: EXIT.done, human: [`Edited the message and asked ${resolved.name ?? resolved.id} again.`] };
}
