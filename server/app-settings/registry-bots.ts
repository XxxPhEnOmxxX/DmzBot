// One bot's own settings, as its Settings panel edits them: each change applies with Undo on a card naming the bot and the
// exact effect, written through PATCH /api/bots/:id so that route's checks still run.
import { avatarIds, resolveAvatarId } from "../../shared/ipe-avatar.ts";
import { z } from "zod";

import { approvalModeFor, type ApprovalMode } from "../../shared/approval-mode.ts";
import { MASCOT_FACE_COLORS, MASCOT_MATERIALS, mascotBodyColorSchema, mascotFaceColorSchema, mascotMaterialSchema } from "../../shared/bot-avatar.ts";
import { BOT_BODY_IDS, botBodyId, botBodySchema } from "../../shared/bot-body.ts";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile.ts";
import { CAPABILITIES } from "../../shared/capabilities.ts";
import { followUpsSchema, USUAL_FOLLOW_UPS, type FollowUps } from "../../shared/follow-ups.ts";
import { TOOL_GROUPS, type ToolGroup } from "../../shared/tool-groups.ts";
import { EFFORT_LEVELS, MASCOT_COLOR_NAMES } from "../../shared/wire.ts";
import type { BotRecord } from "../store.ts";
import { settingsAs } from "./owner-scope.ts";
import { withoutKeys, type BatchWriteResult, type RegistryDeps, type SettingEntry, type WritableSpec } from "./registry.ts";

const botId = z.string().regex(/^[\w-]{1,120}$/);
const botIds = z.union([z.literal("all"), z.array(botId).min(1).max(200)]);
const forSingleBot = <S extends z.ZodRawShape>(shape: S) => withoutKeys(z.object({ botId, ...shape }).strict());
const forBot = <S extends z.ZodRawShape>(shape: S) => withoutKeys(
  z.object({ botId: botId.optional(), botIds: botIds.optional(), ...shape }).strict(),
).refine((value) => ((value as BotInput).botId !== undefined) !== ((value as BotInput).botIds !== undefined), 'name either botId or botIds (an array of ids or "all"), not both');

const APPROVAL: Record<Exclude<ApprovalMode, "custom">, { label: string; effect: (name: string) => string }> = {
  ask: { label: "Ask for approval", effect: (name) => `Make ${name} ask you before each command or file change` },
  edits: { label: "Auto-accept edits", effect: (name) => `Let ${name} edit files without asking; other actions still ask you` },
  auto: { label: "Approve for me", effect: (name) => `Let ${name}'s engine approve routine actions and ask you about the rest` },
  full: { label: "Full access", effect: (name) => `Let ${name} act without asking` },
};
const approvalName = (mode: ApprovalMode) => (mode === "custom" ? "Custom" : APPROVAL[mode].label);

const COMPUTER = {
  auto: "pick its own computer", cloud: "use a cloud desktop", browser: "use only the built-in browser", off: "use no computer",
} as const;
/** Each conversation's level, the bot's where it keeps none of its own. */
const threadModes = (one: BotRecord) => (one.tasks ?? []).map((task) => ({ threadId: task.threadId,
  mode: approvalModeFor({ approvalMode: task.approvalMode ?? one.approvalMode, autoApprove: task.autoApprove ?? one.autoApprove }) }));
const onCustom = (one: BotRecord) => threadModes(one).filter((thread) => thread.mode === "custom");

const onOff = (on: boolean | null) => (on === null ? "follow the app's setting" : on ? "on" : "off");
const on = (field: boolean | undefined) => field !== false;
const set = (field: boolean | undefined) => field === true;
/** What a text needs of the server: an engine's and a bot's name by id. */
type Names = { engine: (id: string) => string; bot: (id: string) => string };
type Selection = z.infer<typeof selection>;
const selection = z.object({ instanceId: z.string().min(1).max(120), model: z.string().min(1).max(200), effort: z.enum(EFFORT_LEVELS).optional() }).strict();
const modelName = (one: Selection, names: Names) => `${names.engine(one.instanceId)} ${one.model}`;
const chainName = (chain: readonly Selection[], names: Names) => (chain.length ? chain.map((one) => modelName(one, names)).join(", ") : "none");
const checkedBy = (check: { checker?: string }, names: Names) => (check.checker ? names.bot(check.checker) : "another model");
/** Where a person does what a bot may only take away from, as the screen names it. */
const onCard = (name: string, ...path: string[]) => `${path.map((part) => `"${part}"`).join(", under ")} on ${name}'s card in the Studio`;
const sendingPlace = (name: string) => onCard(name, "Sending on your behalf", "What it can do on its own");
const researchPlace = (name: string) => onCard(name, "Research", "Capabilities", "What it can do on its own");
const askingAgain = (choice: FollowUps | null): string => {
  const { max, days } = choice ?? USUAL_FOLLOW_UPS;
  if (max === 0) return "(never ask)";
  const waits = days.length === 1 ? `${days[0]} ${days[0] === 1 ? "day" : "days"} each time` : `${days.slice(0, -1).join(", ")} and ${days.at(-1)} days`;
  return `(ask up to ${max} ${max === 1 ? "time" : "times"} in all, waiting ${waits}, then stop)`;
};
/** The other fields the bot panel edits that a loopback caller may set while a bot works; the route checks each one.
 * `was` reads the bot's value as it runs on, defaults included, for Undo. */
const OTHER = {
  title: { label: "title", value: z.string().max(BOT_PROFILE_LIMITS.title), shown: (text: unknown) => `"${String(text)}"`, was: (one: BotRecord) => one.title ?? "" },
  description: { label: "description", value: z.string().max(BOT_PROFILE_LIMITS.description), shown: (text: unknown) => `"${String(text)}"`, was: (one: BotRecord) => one.description ?? "" },
  soul: { label: "instructions", value: z.string().max(4000), shown: (text: unknown) => `"${String(text).slice(0, 120)}${String(text).length > 120 ? "…" : ""}"`, was: (one: BotRecord) => one.soul ?? "" },
  notifications: { label: "notifications", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.notifications) },
  speakReplies: { label: "spoken replies", value: z.boolean(), shown: onOff, was: (one: BotRecord) => set(one.speakReplies) },
  replyStyle: { label: "reply style", value: z.enum(["default", "conversational"]), shown: String, was: (one: BotRecord) => one.replyStyle ?? "default" },
  voice: { label: "voice", value: z.string().max(BOT_PROFILE_LIMITS.voice), shown: String, was: (one: BotRecord) => one.voice ?? "" },
  voiceNotes: { label: "voice notes", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.voiceNotes) },
  voiceNoteEveryReply: { label: "a voice note with every reply", value: z.boolean().nullable(), shown: onOff, was: (one: BotRecord) => one.voiceNoteEveryReply ?? null },
  memoryEnabled: { label: "memory", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.memoryEnabled) },
  memoryUpkeep: { label: "memory upkeep", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.memoryUpkeep) },
  memoryLearnAboutMe: { label: "learning facts into About me", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.memoryLearnAboutMe) },
  helperModel: { label: "helper model", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.helperModel) },
  browser: { label: "built-in browser", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.browser) },
  recordBrowserSteps: { label: "saving browser steps", value: z.boolean(), shown: onOff, was: (one: BotRecord) => set(one.recordBrowserSteps) },
  composio: { label: "connected apps", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.composio) },
  xResearch: { label: "X research", value: z.boolean(), shown: onOff, was: (one: BotRecord) => on(one.xResearch) },
  parkDirectMessages: { label: "holding direct messages behind delegated work", value: z.boolean(), shown: onOff, was: (one: BotRecord) => set(one.parkDirectMessages) },
  cacheKeepWarm: { label: "keeping its cache warm", value: z.boolean().nullable(), shown: onOff, was: (one: BotRecord) => one.cacheKeepWarm ?? null },
  autoStartVps: { label: "starting its own server", value: z.boolean(), shown: onOff, was: (one: BotRecord) => set(one.autoStartVps) },
  computer: { label: "computer", value: z.enum(["auto", "cloud", "browser", "off"]), shown: (kind: unknown) => COMPUTER[kind as keyof typeof COMPUTER], was: (one: BotRecord) => one.computer ?? "auto" },
  avatarId: { label: "avatar", value: z.enum(avatarIds), shown: String, was: (one: BotRecord) => resolveAvatarId(one.avatarId, one.mascotBody) },
  mascotBody: { label: "mascot body", value: botBodySchema, shown: String, was: (one: BotRecord) => botBodyId(one.mascotBody) },
  mascotFaceColor: { label: "mascot face colour", value: mascotFaceColorSchema.nullable(), shown: (color: unknown) => (color === null ? "the default" : String(color)), was: (one: BotRecord) => one.mascotFaceColor ?? null },
  mascotBodyColor: { label: "mascot body colour", value: mascotBodyColorSchema.nullable(), shown: (color: unknown) => (color === null ? "the bot's own colour" : String(color)), was: (one: BotRecord) => one.mascotBodyColor ?? null },
  mascotMaterial: { label: "mascot material", value: mascotMaterialSchema.nullable(), shown: (material: unknown) => (material === null ? "flat" : String(material)), was: (one: BotRecord) => one.mascotMaterial ?? null },
  followUps: { label: "questions about a pending request", value: followUpsSchema.nullable(), shown: (choice: unknown) => askingAgain(choice as FollowUps | null), was: (one: BotRecord) => one.followUps ?? null },
  fallback: {
    label: "backup models", value: z.array(selection).max(5), shown: (chain: unknown, names: Names) => chainName(chain as Selection[], names), was: (one: BotRecord) => one.fallback ?? [],
    say: (name: string, chain: unknown, names: Names) => ((chain as Selection[]).length ? `Set ${name}'s backup models to ${chainName(chain as Selection[], names)}` : `Remove ${name}'s backup models`),
  },
  imageModelSelection: {
    label: "image model", value: selection.nullable(), shown: (one: unknown, names: Names) => (one ? modelName(one as Selection, names) : "the bot's own"), was: (one: BotRecord) => one.imageModelSelection ?? null,
    say: (name: string, one: unknown, names: Names) => (one ? `Use ${names.engine((one as Selection).instanceId)}, model ${(one as Selection).model}, for ${name}'s images` : `${name} reads images with its own model`),
  },
  checkWork: {
    label: "check before done", value: z.object({ checker: botId.optional() }).strict().nullable(), shown: (check: unknown, names: Names) => (check ? `checked by ${checkedBy(check as { checker?: string }, names)}` : "off"), was: (one: BotRecord) => one.checkWork ?? null,
    say: (name: string, check: unknown, names: Names) => (check ? `Turn on check before done for ${name}, checked by ${checkedBy(check as { checker?: string }, names)}` : `Turn off check before done for ${name}`),
  },
  lightPeerTurns: {
    label: "light turns for teammates", value: z.boolean(), shown: onOff, was: (one: BotRecord) => set(one.lightPeerTurns),
    say: (name: string, light: unknown) => `Turn ${light ? "on" : "off"} light turns for teammates on ${name}`,
  },
  /** Only "ask" is a bot's to say; the earlier rule, or none, comes back by Undo. */
  outbound: {
    label: "sending on a person's behalf", value: z.enum(["ask", "allow"]), shown: () => "ask first", was: (one: BotRecord) => one.outbound ?? null,
    say: (name: string) => `Make ${name} ask before sending on a person's behalf`,
  },
  stopAlwaysAllowing: {
    label: "stop always allowing", value: z.array(z.string().min(1).max(200)).min(1).max(200), shown: (keys: unknown) => (keys as string[]).join(", "), was: (one: BotRecord) => one.alwaysAllow ?? [],
    say: (name: string, keys: unknown) => `Stop always allowing ${(keys as string[]).join(", ")} on ${name}`,
  },
} as const;
type OtherField = keyof typeof OTHER;
const toolGroups = z.array(z.enum(TOOL_GROUPS)).max(TOOL_GROUPS.length).optional();
const groupNames = (groups: readonly ToolGroup[]) => groups.map((group) => CAPABILITIES[group].label).join(", ");
/** Research has two switches here. Turning one on says who still goes without it by the other. */
const researchStaysOff = (bots: readonly BotRecord[], held: (one: BotRecord) => boolean, until: string) => {
  const names = bots.filter(held).map((one) => one.name);
  return names.length ? `. Research stays off for ${names.join(", ")} until ${until}` : "";
};
const afterTrim = (bots: readonly BotRecord[], turnOn: readonly ToolGroup[]) => turnOn.includes("research")
  ? researchStaysOff(bots, (one) => one.xResearch === false, `someone turns it on in ${researchPlace("the bot")}`) : "";
const formatBots = (bots: readonly BotRecord[]) => (
  bots.length <= 3
    ? `${bots.length} bots (${bots.map((one) => one.name).join(", ")})`
    : `${bots.length} bots`
);
const fieldsOf = (value: Record<string, unknown>) => Object.keys(value).filter((field): field is OtherField => field in OTHER);
const labelled = (field: OtherField, value: unknown, names: Names) => `${OTHER[field].label} ${(OTHER[field].shown as (value: unknown, names: Names) => string)(value, names)}`;
const otherChanges = (value: Record<string, unknown>, names: Names) => fieldsOf(value).map((field) => labelled(field, value[field], names)).join("; ");
/** One bot: the fields with a sentence of their own say it, the others go after its name. */
const oneBotChanges = (name: string, value: Record<string, unknown>, names: Names) => {
  const fields = fieldsOf(value), says = (field: OtherField) => (OTHER[field] as { say?: (name: string, value: unknown, names: Names) => string }).say;
  const plain = fields.filter((field) => !says(field)).map((field) => labelled(field, value[field], names)).join("; ");
  return [plain ? `${name}: ${plain}` : "", ...fields.flatMap((field) => says(field)?.(name, value[field], names) ?? [])].filter(Boolean).join("; ");
};
const capitalize = (line: string) => (line ? `${line[0]!.toUpperCase()}${line.slice(1)}` : line);
const BOT_TARGET = '"botId" or "botIds":[...]|"all"';

type BotInput = { botId?: string; botIds?: "all" | string[] };
type SingleTarget<V extends BotInput> = Omit<V, "botId" | "botIds"> & { botId: string };
const stripTarget = <V extends BotInput>(value: V, id: string): SingleTarget<V> => {
  const { botId: _id, botIds: _ids, ...rest } = value;
  return { ...rest, botId: id } as SingleTarget<V>;
};
const isRestore = <V extends BotInput>(value: unknown): value is { restore: Array<SingleTarget<V>> } =>
  Boolean(value && typeof value === "object" && "restore" in value && Array.isArray((value as { restore?: unknown }).restore));

export function botEntries(deps: Pick<RegistryDeps, "bots" | "preferences" | "profileOff" | "engines" | "patchBot" | "restoreThreadMode" | "seesBot">, writable: (spec: WritableSpec) => SettingEntry): SettingEntry[] {
  const byProfile = (one: BotRecord, group: ToolGroup) => Boolean(deps.profileOff?.(one).includes(group));
  const offNow = (one: BotRecord) => TOOL_GROUPS.filter((group) => one.toolsOff?.includes(group) || (byProfile(one, group) && !one.toolsOn?.includes(group)));
  /** What the profile already turns off is only an exception made or taken back, so Undo leaves the bot as it was. */
  const switched = (one: BotRecord, turnOff: readonly ToolGroup[], turnOn: readonly ToolGroup[]) => ({
    toolsOff: TOOL_GROUPS.filter((group) => one.toolsOff?.includes(group) ? !turnOn.includes(group) : turnOff.includes(group) && !byProfile(one, group)),
    ...(one.capabilityProfile ? { toolsOn: TOOL_GROUPS.filter((group) => turnOn.includes(group) ? byProfile(one, group) || one.toolsOn?.includes(group) : one.toolsOn?.includes(group) && !turnOff.includes(group)) } : {}),
  });
  const bot = (id: string) => deps.bots().find((candidate) => candidate.id === id);
  const missing = (id: string) => ({ refusal: `No bot has the id ${id}. Use list_bots for the ids.` });
  const names: Names = { engine: (id) => deps.engines().find((candidate) => candidate.instanceId === id)?.name ?? id, bot: (id) => bot(id)?.name ?? id };
  // Security invariant: the write goes through as the server itself, so whether the person reaches the checker is asked here,
  // and a bot they don't reach reads like one that isn't there.
  const reaches = (id: string) => {
    const as = settingsAs.getStore();
    return Boolean(bot(id)) && (!as || deps.seesBot?.(as.person, id) === true);
  };
  const otherRefusal = (one: BotRecord, value: Record<string, unknown>): string | null => {
    const { fallback, imageModelSelection, checkWork, xResearch, outbound, stopAlwaysAllowing } = value as {
      fallback?: Selection[]; imageModelSelection?: Selection | null; checkWork?: { checker?: string } | null; xResearch?: boolean; outbound?: "ask" | "allow"; stopAlwaysAllowing?: string[] };
    const unknown = [...(fallback ?? []), ...(imageModelSelection ? [imageModelSelection] : [])].find(({ instanceId }) => !deps.engines().some((engine) => engine.instanceId === instanceId));
    if (unknown) return `No engine has the id ${unknown.instanceId}. Use list_models for engine and model ids.`;
    if (checkWork?.checker !== undefined && (checkWork.checker === one.id || !reaches(checkWork.checker))) return "checkWork.checker must be another bot here that you can reach";
    // Security invariant: what gives a bot more is the person's to do on the screen (2026-12-27-91).
    if (outbound === "allow") return `Letting ${one.name} send without asking is a person's to do, in ${sendingPlace(one.name)}. Tell the user where.`;
    if (xResearch === true) return `Turning on research the company pays for is a person's to do, in ${researchPlace(one.name)}. Tell the user where.`;
    const absent = stopAlwaysAllowing?.find((key) => !one.alwaysAllow?.includes(key));
    return absent === undefined ? null : `${one.name} doesn't always allow ${absent}`;
  };
  const everyBot = (line: (one: BotRecord) => string) => () => deps.bots().map((one) => `${one.name}: ${line(one)}`).join("; ");
  const resolveTargets = (value: BotInput): { bots: BotRecord[] } | { refusal: string } => {
    if (value.botIds === "all") {
      const all = deps.bots();
      return all.length ? { bots: all } : { refusal: "There are no bots to change." };
    }
    const found: BotRecord[] = [];
    for (const id of new Set(value.botIds)) {
      const one = bot(id);
      if (!one) return missing(id);
      found.push(one);
    }
    return { bots: found };
  };
  const dedupRefusals = (reasons: readonly string[]) => [...new Set(reasons)].join(" ");

  /** A per-bot entry: `effect` names the change for the card, or refuses it, once the bot is known to exist; `was` is the
   * same bot's value before it, for Undo. Entries with `bulkEffect` also accept `botIds` (`["id", ...]` or `"all"`). */
  const perBot = <V extends BotInput>(spec: Omit<WritableSpec, "current" | "write" | "writeBatch" | "describe" | "value"> & {
    value: z.ZodType<V>;
    effect(one: BotRecord, value: SingleTarget<V>): { change: string } | { refusal: string };
    bulkEffect?(bots: BotRecord[], value: Omit<V, "botId" | "botIds">): string;
    was(one: BotRecord, value: SingleTarget<V>): SingleTarget<V>;
    patch(one: BotRecord, value: SingleTarget<V>): Record<string, unknown>;
    /** Undo only: what `patch` cannot set back, once it has applied. */
    restored?(item: SingleTarget<V>): void;
  }) => {
    const singleOutcome = (one: BotRecord, value: V) => spec.effect(one, stripTarget(value, one.id));
    const singleChange = (one: BotRecord, value: V) => {
      const outcome = singleOutcome(one, value);
      return "change" in outcome ? outcome.change : one.name;
    };
    const writeBatch = spec.bulkEffect
      ? async (value: V): Promise<BatchWriteResult> => {
          const resolved = resolveTargets(value);
          if ("refusal" in resolved) return { refusal: resolved.refusal, change: "", before: undefined };
          const applied: Array<{ snapshot: BotRecord; singleText: string }> = [];
          const restores: Array<SingleTarget<V>> = [];
          const skipped: Array<{ botId: string; name: string; reason: string }> = [];
          for (const one of resolved.bots) {
            const single = stripTarget(value, one.id);
            const checked = spec.effect(one, single);
            if ("refusal" in checked) {
              skipped.push({ botId: one.id, name: one.name, reason: checked.refusal });
              continue;
            }
            const snapshot = { ...one };
            const prior = spec.was(one, single);
            const refusal = await deps.patchBot(one.id, spec.patch(one, single));
            if (refusal) {
              skipped.push({ botId: one.id, name: one.name, reason: refusal });
              continue;
            }
            applied.push({ snapshot, singleText: checked.change });
            restores.push(prior);
          }
          if (!applied.length) return { refusal: dedupRefusals(skipped.map((item) => item.reason)), change: "", before: undefined };
          const change = applied.length === 1
            ? applied[0]!.singleText
            : spec.bulkEffect!(applied.map((item) => item.snapshot), value);
          return { change, before: { restore: restores }, ...(skipped.length ? { skipped } : {}) };
        }
      : undefined;

    return writable({
      ...spec,
      current: (value: V) => {
        if (value.botId === undefined) return undefined;
        const one = bot(value.botId);
        return one ? spec.was(one, stripTarget(value, one.id)) : undefined;
      },
      describe: (value: V) => {
        if (value.botId !== undefined) {
          const one = bot(value.botId);
          return one ? singleOutcome(one, value) : missing(value.botId);
        }
        const resolved = resolveTargets(value);
        if ("refusal" in resolved) return resolved;
        const passing: BotRecord[] = [];
        const reasons: string[] = [];
        for (const one of resolved.bots) {
          const checked = singleOutcome(one, value);
          if ("refusal" in checked) reasons.push(checked.refusal);
          else passing.push(one);
        }
        if (!passing.length) return { refusal: dedupRefusals(reasons) };
        if (passing.length === 1) return { change: singleChange(passing[0]!, value) };
        return { change: spec.bulkEffect ? spec.bulkEffect(passing, value) : `Update ${formatBots(passing)}` };
      },
      write: async (value: V | { restore: Array<SingleTarget<V>> }) => {
        if (isRestore(value)) {
          const errors: string[] = [];
          const remaining: Array<SingleTarget<V>> = [];
          for (const item of value.restore) {
            const one = bot(item.botId);
            const refusal = one ? await deps.patchBot(one.id, spec.patch(one, item)) : missing(item.botId).refusal;
            if (refusal) {
              errors.push(refusal);
              remaining.push(item);
            } else spec.restored?.(item);
          }
          value.restore.splice(0, value.restore.length, ...remaining);
          return errors.length ? dedupRefusals(errors) : null;
        }
        const one = value.botId === undefined ? undefined : bot(value.botId);
        if (!one) return missing(value.botId ?? "").refusal;
        const item = stripTarget(value, one.id);
        const refusal = await deps.patchBot(one.id, spec.patch(one, item));
        // Undo of a single bot arrives here as its own earlier value, which the schema never lets a request carry.
        if (!refusal) spec.restored?.(item);
        return refusal;
      },
      ...(writeBatch ? { writeBatch } : {}),
    });
  };

  const others = (Object.keys(OTHER) as OtherField[]).filter((field) => field !== "followUps" || deps.preferences);
  return [
    perBot({
      id: "bots.approvalModes", label: "Approval mode", help: "What one or more bots may do without asking you, on every one of their conversations.", where: "bot-settings",
      synonyms: ["permissions", "full access", "approve", "ask", "approval", "autonomy", "approve for me", "auto-accept edits"],
      value: forBot({ mode: z.enum(["ask", "edits", "auto", "full"]) }),
      allowed: `{${BOT_TARGET},"mode"} with mode ask (Ask for approval), edits (Auto-accept edits), auto (Approve for me) or full (Full access). Custom: in Settings, needs bots' trust`,
      read: everyBot((one) => approvalName(approvalModeFor(one))),
      effect: (one, { mode }) => {
        if (approvalModeFor(one) !== "custom" && onCustom(one).length) return { refusal: `A conversation of ${one.name} is on Custom approval, which only the person changes, in that conversation's approval menu. Tell them.` };
        if (approvalModeFor(one) === "custom") return { refusal: `${one.name} is on Custom approval; a person with bots' trust permission changes it in ${one.name}'s Settings. Tell the user where.` };
        return { change: `${APPROVAL[mode].effect(one.name)} (${APPROVAL[mode].label})` };
      },
      bulkEffect: (bots, { mode }) => `Set approval mode to ${APPROVAL[mode].label} for ${formatBots(bots)}`,
      was: (one, { botId }) => ({ botId, mode: approvalModeFor(one) as Exclude<ApprovalMode, "custom">, threads: threadModes(one) }),
      patch: (_one, { mode }) => ({ approvalMode: mode, applyToAllThreads: true }),
      restored: (item) => {
        for (const thread of (item as { threads?: ReturnType<typeof threadModes> }).threads ?? []) deps.restoreThreadMode(item.botId, thread.threadId, thread.mode);
      },
      // Each bot's level and the conversations that differ from it: one the person moves after the change makes Undo stale.
      undoTag: (before) => ((before as { restore?: Array<{ botId: string }> }).restore ?? [before as { botId: string }]).map(({ botId }) => {
        const one = bot(botId);
        return JSON.stringify(one ? [botId, approvalModeFor(one), threadModes(one).filter((thread) => thread.mode !== approvalModeFor(one))] : [botId]);
      }).join(),
    }),
    perBot({
      id: "bots.name", label: "Bot name", help: "A bot's name, as the sidebar and chats show it.", where: "bot-settings", synonyms: ["rename", "name", "call", "bot name"],
      value: forSingleBot({ name: z.string().trim().min(1).max(BOT_PROFILE_LIMITS.name) }), allowed: '{"botId","name"}', read: everyBot((one) => one.name),
      effect: (one, { name }) => ({ change: `Rename ${one.name} to "${name}"` }), was: (one, { botId }) => ({ botId, name: one.name }), patch: (_one, { name }) => ({ name }),
    }),
    perBot({
      id: "bots.color", label: "Bot colour", help: "A bot's colour in the sidebar and its chat, for one or more bots.", where: "bot-settings", synonyms: ["color", "colour", "tint", "bot color"],
      value: forBot({ color: z.enum(MASCOT_COLOR_NAMES) }), allowed: `{${BOT_TARGET},"color"} with color one of ${MASCOT_COLOR_NAMES.join(", ")}`, read: everyBot((one) => one.color),
      effect: (one, { color }) => ({ change: `Make ${one.name} ${color}` }), bulkEffect: (bots, { color }) => `Make ${formatBots(bots)} ${color}`, was: (one, { botId }) => ({ botId, color: one.color }), patch: (_one, { color }) => ({ color }),
    }),
    perBot({
      id: "bots.model", label: "Bot model", help: "The engine and model one or more bots run on, for their conversations. Ids come from list_models.", where: "bot-settings",
      synonyms: ["model", "engine", "switch model", "change model", "effort", "reasoning"],
      value: forBot({ instanceId: z.string().min(1).max(120), model: z.string().min(1).max(200), effort: z.enum(EFFORT_LEVELS).optional() }),
      allowed: `{${BOT_TARGET},"instanceId","model","effort"?} from list_models`, read: everyBot((one) => `${one.modelSelection.instanceId} / ${one.modelSelection.model}`),
      effect: (one, { instanceId, model, effort }) => {
        const engine = deps.engines().find((candidate) => candidate.instanceId === instanceId);
        if (!engine) return { refusal: `No engine has the id ${instanceId}. Use list_models for engine and model ids.` };
        return { change: `Move ${one.name} to ${engine.name}, model ${model}${effort ? `, ${effort} effort` : ""}` };
      },
      bulkEffect: (bots, { instanceId, model, effort }) => {
        const engineName = deps.engines().find((candidate) => candidate.instanceId === instanceId)?.name ?? instanceId;
        return `Move ${formatBots(bots)} to ${engineName}, model ${model}${effort ? `, ${effort} effort` : ""}`;
      },
      was: (one, { botId }) => ({ botId, instanceId: one.modelSelection.instanceId, model: one.modelSelection.model, ...(one.modelSelection.effort ? { effort: one.modelSelection.effort } : {}) }),
      patch: (_one, { instanceId, model, effort }) => ({ modelSelection: { instanceId, model, ...(effort ? { effort } : {}) }, requireAvailableModel: true }),
    }),
    perBot({
      id: "bots.archived", label: "Archived bots", help: "Archive one or more bots to take them out of the sidebar, keeping their chats; false brings them back.", where: "sidebar",
      synonyms: ["archive", "unarchive", "restore bot", "hide bot", "show bot", "hidden"],
      value: forBot({ archived: z.boolean() }), allowed: `{${BOT_TARGET},"archived":true|false}`, read: () => deps.bots().filter((one) => one.hidden).map((one) => one.name).join(", "),
      effect: (one, { archived }) => one.defaultBot && archived ? { refusal: `${one.name} is this place's own bot and is never archived. To take it out of the sidebar use sidebar.showHelper.` }
        : { change: archived ? `Archive ${one.name}: it leaves the sidebar and keeps its chats` : `Bring ${one.name} back to the sidebar` },
      bulkEffect: (bots, { archived }) => archived
        ? `Archive ${formatBots(bots)}: they leave the sidebar and keep their chats`
        : `Bring ${formatBots(bots)} back to the sidebar`,
      was: (one, { botId }) => ({ botId, archived: one.hidden === true }),
      patch: (_one, { archived }) => ({ hidden: archived }),
    }),
    writable({
      id: "sidebar.showHelper", label: "Show DmzBot in the sidebar", help: "Whether this place's own bot, DmzBot, has a row in the sidebar; it keeps working either way.", where: "show-helper",
      synonyms: ["helper", "starter", "default bot", "dmzbot", "show helper"], value: z.boolean(), allowed: "true or false",
      current: () => { const helper = deps.bots().find((one) => one.defaultBot); return helper ? !helper.sidebarHidden : undefined; },
      describe: (show: boolean) => (deps.bots().some((one) => one.defaultBot) ? { change: show ? "Show DmzBot in the sidebar" : "Take DmzBot out of the sidebar; it keeps working" } : { refusal: "This place has no DmzBot of its own." }),
      write: (show: boolean) => { const helper = deps.bots().find((one) => one.defaultBot); return helper ? deps.patchBot(helper.id, { sidebarHidden: !show }) : Promise.resolve("This place has no DmzBot of its own."); },
    }),
    perBot({
      id: "bots.tools", label: "Bot tool groups", where: "bot-settings",
      help: `Turn groups of one or more bots' built-in tools off to make every request smaller, or back on: ${TOOL_GROUPS.map((group) => `${group} (${CAPABILITIES[group].label})`).join(", ")}. Memory, the browser, connected apps and the permission for research (xResearch) are in bots.settings.`,
      synonyms: ["tools", "tool groups", "turn off tools", "data", "pages", "publish", "images", "email", "tokens", "smaller requests"],
      value: forBot({ turnOff: toolGroups, turnOn: toolGroups })
        .refine((value) => Boolean(value.turnOff?.length || value.turnOn?.length), "name a group in turnOff or turnOn")
        .refine((value) => !value.turnOff?.some((group) => value.turnOn?.includes(group)), "a group can't be in both turnOff and turnOn"),
      allowed: `{${BOT_TARGET},"turnOff"?:[...],"turnOn"?:[...]} with groups from ${TOOL_GROUPS.join(", ")}`,
      read: everyBot((one) => (offNow(one).length ? `off: ${groupNames(offNow(one))}` : "all on")),
      effect: (one, { turnOff = [], turnOn = [] }) => ({ change: `${one.name}: ${[turnOff.length ? `turn off ${groupNames(turnOff)}` : "", turnOn.length ? `turn on ${groupNames(turnOn)}` : ""].filter(Boolean).join("; ")}${afterTrim([one], turnOn)}` }),
      bulkEffect: (bots, { turnOff = [], turnOn = [] }) => `${[turnOff.length ? `Turn off ${groupNames(turnOff)}` : "", turnOn.length ? `Turn on ${groupNames(turnOn)}` : ""].filter(Boolean).join("; ")} for ${formatBots(bots)}${afterTrim(bots, turnOn)}`,
      was: (one, { botId }) => ({ botId, turnOff: offNow(one), turnOn: TOOL_GROUPS.filter((group) => !offNow(one).includes(group)) }),
      // What the bot has off beyond these groups stays off.
      patch: (one, { turnOff = [], turnOn = [] }: { turnOff?: readonly ToolGroup[]; turnOn?: readonly ToolGroup[] }) => switched(one, turnOff, turnOn),
    }),
    perBot({
      id: "bots.settings", label: "Other bot settings", help: `More of one or more bots' own settings: ${others.map((field) => OTHER[field].label).join(", ")}.`, where: "bot-settings",
      synonyms: ["voice", "voice notes", "memory", "notifications", "browser", "instructions", "soul", "title", "description", "reply style", "computer", "desktop", "composio", "x research", "keep warm", "look", "avatar", "mascot", "body", "shape", "material", "backup models", "fallback", "image model", "check before done", "light turns", "send without asking", "always allowed"],
      value: forBot(Object.fromEntries(others.map((field) => [field, OTHER[field].value.optional()])) as { [F in OtherField]: z.ZodOptional<(typeof OTHER)[F]["value"]> })
        .refine((value) => Object.keys(value).some((field) => field !== "botId" && field !== "botIds"), "name at least one setting besides botId or botIds"),
      allowed: `{${BOT_TARGET}, ...one or more of ${others.join(", ")}}. avatarId: ${avatarIds.join(", ")}; mascotBody: ${BOT_BODY_IDS.join(", ")}; mascotFaceColor: ${MASCOT_FACE_COLORS.join(", ")} or null; mascotBodyColor: #rrggbb or null; mascotMaterial: ${MASCOT_MATERIALS.join(", ")} or null; fallback: [{"instanceId","model","effort"?}, up to 5] from list_models, [] for none; imageModelSelection: {"instanceId","model"} or null; checkWork: {"checker"?: a bot id} or null; outbound: "ask" only; xResearch: false only; stopAlwaysAllowing: [tool keys the bot always allows]${deps.preferences ? '; followUps: {"max":0 to 5 questions in all,"days":[days to wait after each, 1 to 30]} or null for the usual' : ""}`,
      read: () => "use get on a bot's own fields through list_bots",
      effect: (one, value) => {
        const refusal = otherRefusal(one, value);
        return refusal ? { refusal } : { change: oneBotChanges(one.name, value, names) };
      },
      bulkEffect: (bots, value) => `${capitalize(otherChanges(value, names))} for ${formatBots(bots)}`,
      // What is taken out of the always-allowed list is put back as the list, which takes `bots.trust` to restore (permissions.ts).
      was: (one, value) => ({ botId: one.id, ...Object.fromEntries(fieldsOf(value).map((field) => [field === "stopAlwaysAllowing" ? "alwaysAllow" : field, OTHER[field].was(one)])) }),
      undoTag: (before) => {
        const items = isRestore(before)
          ? before.restore
          : before && typeof before === "object" && "botId" in before
            ? [before as Record<string, unknown>]
            : [];
        return JSON.stringify(items.map((item) => {
          const one = bot(String(item.botId));
          if (!one) return [item.botId, null];
          return [
            item.botId,
            Object.keys(item)
              .filter((field) => field in OTHER || field === "alwaysAllow")
              .sort()
              .map((field) => [field, field === "alwaysAllow" ? one.alwaysAllow ?? [] : OTHER[field as OtherField].was(one)]),
          ];
        }));
      },
      patch: (one, { botId: _id, computer, outbound, stopAlwaysAllowing, ...rest }: Record<string, unknown>) => ({
        ...rest,
        ...(computer ? { computer: computer === "auto" ? null : computer } : {}),
        // Undo brings the stored rule, or null for none.
        ...(outbound === undefined ? {} : { outbound: typeof outbound === "string" ? { policy: outbound } : outbound }),
        ...(stopAlwaysAllowing ? { alwaysAllow: (one.alwaysAllow ?? []).filter((key) => !(stopAlwaysAllowing as string[]).includes(key)) } : {}),
      }),
    }),
  ];
}
