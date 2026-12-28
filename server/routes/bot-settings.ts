import { approvalModeFor, type ApprovalMode } from "../../shared/approval-mode.ts";
import { botAvatarUrlFromStoredPath } from "../../shared/bot-avatar.ts";
import type { CommandAllowlistResponse } from "../../shared/command-allowlist.ts";
import type { WireBot } from "../../shared/wire.ts";
import { deleteAttachment, saveImage } from "../attachments.ts";
import { MAX_ALWAYS_ALLOW, withAlwaysAllowKey } from "../always-allow.ts";
import { avatarGenerationRequestSchema, avatarGenerationStateMatches, generateAvatarImage, snapshotAvatarGenerationState } from "../avatar-image.ts";
import { parseBotProfilePatch } from "../bot-profile.ts";
import { commandAllowlistCandidate, type CommandAllowlistStore } from "../command-allowlist.ts";
import type { AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import type { createApprovalModeSupport } from "../harness-capabilities.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import { profileSnapshot } from "../profile-revision.ts";
import { recordProfileChange } from "../profile-versions.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";
import type { ModelSelectionCheck } from "./bots-create.ts";
import { PASS, type RouteHandler } from "./table.ts";
import { pinnedClientThreadGuard } from "./pinned-client-thread.ts";
import { sawThread } from "../thread-presence.ts";
import { stillHeldUnread } from "../host/room-reads.ts";
import { refusalBody, refusalText, userError } from "../user-errors.ts";
import { readThreadNotifications, type NotificationListed } from "./notifications.ts";

export interface BotSettingsRouteDeps {
  store: Store;
  cfg: AppConfig;
  registry: Pick<ProviderRegistry, "get">;
  commandAllowlist: Pick<CommandAllowlistStore, "add" | "remove">;
  commandAllowlistDrivers: ReadonlySet<string>;
  supportsApprovalMode: ReturnType<typeof createApprovalModeSupport>;
  directTurnBots: { get(threadId: string): BotRecord | undefined };
  broadcast(payload: Record<string, unknown>): void;
  notificationListed: NotificationListed;
  wireBot(bot: BotRecord): WireBot;
  storedAvatarExists(avatarUrl: string): boolean;
  requestedTaskBot(botId: string, rawThreadId: unknown): BotRecord;
  threadBusy(botId: string, threadId: string): boolean;
  activeGroupTurnForBot(botId: string): { group: GroupRecord; threadId: string } | null;
  checkedModelSelection(raw: unknown, current?: { selection: ModelSelection; busy: boolean }, requireAvailableModel?: boolean): ModelSelectionCheck;
  engineSwitchNeedsAsk(mode: ApprovalMode, from: ModelSelection, to: ModelSelection): boolean;
  readCursor(threadId: string): { lastReadMessageId?: string };
  canManageCommandAllowlist(auth: RequestAuth): boolean;
  commandAllowlistResponse(bot: BotRecord): CommandAllowlistResponse;
  cardAnswerRefusal(auth: RequestAuth, threadId: string, requestId: string, behavior: string): string | null;
  /** Saves a grant that is the caller's own and not the bot's (host/tool-grants.ts); null for one that is the bot's. */
  ownGrant?(auth: RequestAuth, botId: string, allowKey: string): { status: 200 | 400 | 403 } | null;
  /** What the caller may do with the bot (shared/bot-access.ts). */
  levelOf(auth: RequestAuth, botId: string): "none" | "view" | "chat" | "edit";
  /** Server mode: the caller's own private conversation selected on this bot, when they have one. */
  ownThread?(auth: RequestAuth, bot: BotRecord): string | undefined;
  /** A person opened this conversation (a Team Cloud's Needs you lines for them there are done). */
  threadRead?(auth: RequestAuth, threadId: string): void;
  /** A Team Cloud: marks a bot's shared conversation read or unread for this person alone (host/room-reads.ts); false
   * for a private chat, which keeps its one mark. */
  personMarkThread?(auth: RequestAuth, threadId: string, unread: boolean): boolean;
  /** A Team Cloud: whether this person's unread mark on a bot's shared conversation still holds; null for a private chat. */
  personHeldUnread?(auth: RequestAuth, threadId: string): boolean | null;
}

export function createBotSettingsRoutes(deps: BotSettingsRouteDeps): RouteHandler {
  const {
    store, cfg, registry, commandAllowlist,
    commandAllowlistDrivers: COMMAND_ALLOWLIST_DRIVERS,
    supportsApprovalMode, directTurnBots, broadcast, notificationListed, wireBot, storedAvatarExists,
    requestedTaskBot, threadBusy, activeGroupTurnForBot, checkedModelSelection, engineSwitchNeedsAsk, readCursor,
    canManageCommandAllowlist, commandAllowlistResponse, cardAnswerRefusal,
  } = deps;
  const pinnedClientThread = pinnedClientThreadGuard(store);
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    let m: RegExpMatchArray | null = null;
    const requirePinnedClientThread = pinnedClientThread(auth);
    m = path.match(/^\/api\/bots\/([\w-]+)\/avatar\/generate$/);
    if (m && method === "POST") {
      const existing = store.bot(m[1]);
      if (!existing) return json(res, 404, { error: "no such bot" });
      // Snapshot the fields this request owns before the first await, so a late result cannot win.
      const initialAvatar = snapshotAvatarGenerationState(existing);
      const parsed = avatarGenerationRequestSchema.safeParse(await readBody(req));
      if (!parsed.success) {
        return json(res, 400, { error: `prompt must be at most 400 characters` });
      }
      const generated = await generateAvatarImage(cfg, existing, parsed.data.prompt);
      const current = store.bot(existing.id);
      if (!current) return json(res, 404, { error: "no such bot" });
      if (!avatarGenerationStateMatches(initialAvatar, current)) {
        return json(res, 409, { error: "avatar changed while generation was in progress" });
      }
      const saved = saveImage(generated.bytes, generated.mime);
      const avatarUrl = botAvatarUrlFromStoredPath(saved.path);
      if (!avatarUrl) throw Object.assign(new Error("Could not store the generated avatar"), { status: 500 });
      const avatarCrop = initialAvatar.avatarCrop && initialAvatar.avatarCrop !== "mascot"
        ? initialAvatar.avatarCrop
        : "circle";
      const bot = store.patchBot(current.id, { avatarUrl, avatarCrop });
      if (!bot) {
        deleteAttachment(saved.path);
        return json(res, 404, { error: "no such bot" });
      }
      const visible = wireBot(bot);
      broadcast({ kind: "bot", bot: visible });
      return json(res, 201, { avatarUrl, bot: visible });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/profile$/);
    if (m && method === "PATCH") {
      const parsed = parseBotProfilePatch(await readBody(req), true);
      if (!parsed.ok) return json(res, 400, refusalText(parsed.error));
      if (parsed.patch.avatarUrl && !storedAvatarExists(parsed.patch.avatarUrl)) {
        return json(res, 400, { error: "avatarUrl must reference an existing stored image" });
      }
      const existingBot = store.bot(m[1]);
      const beforeProfile = existingBot ? profileSnapshot(existingBot) : undefined;
      const bot = store.patchBotProfile(m[1], parsed.patch);
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (beforeProfile) recordProfileChange(bot.id, "user", "api", beforeProfile, profileSnapshot(bot));
      const visible = wireBot(bot);
      broadcast({ kind: "bot", bot: visible });
      return json(res, 200, { bot: visible });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/model$/);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      if (body && typeof body === "object" && !Array.isArray(body)) {
        const unsupported = Object.keys(body).find(
          (key) => key !== "instanceId" && key !== "model" && key !== "effort" && key !== "variant",
        );
        if (unsupported) return json(res, 400, { error: `unsupported model field: ${unsupported}` });
      }
      const existing = store.bot(m[1]);
      if (!existing) return json(res, 404, { error: "no such bot" });
      // On a server a session names no conversation here: what moves is the bot's default and the caller's own private
      // conversation, never the one another person has open.
      const perPerson = auth.kind === "session" && deps.ownThread && store.tasks(existing.id).length > 1;
      if (!perPerson) requirePinnedClientThread(existing.id, undefined);
      const ownId = perPerson ? deps.ownThread!(auth, existing) : undefined;
      const selected = perPerson && !ownId ? existing : requestedTaskBot(existing.id, ownId);
      if (existing.approvalGrant) {
        return json(res, 409, { error: "wait for the approval-level change to finish before changing models" });
      }
      const checked = checkedModelSelection(
        body,
        { selection: selected.modelSelection, busy: !(perPerson && !ownId) && threadBusy(selected.id, selected.threadId) },
        true,
      );
      if (!checked.ok) return json(res, checked.status, refusalBody(checked));
      if (activeGroupTurnForBot(existing.id)) {
        const groupChecked = checkedModelSelection(checked.selection, { selection: existing.modelSelection, busy: true });
        if (!groupChecked.ok) return json(res, groupChecked.status, refusalBody(groupChecked));
      }
      if ([existing, selected].some((owner) => {
        const mode = approvalModeFor(owner);
        return mode === "custom" &&
          (!supportsApprovalMode(checked.selection, mode) || engineSwitchNeedsAsk(mode, owner.modelSelection, checked.selection));
      })) {
        return json(res, 400, {
          error: "Changing providers with elevated permissions requires choosing Ask first",
        });
      }
      const bot = store.patchBot(existing.id, { modelSelection: checked.selection });
      if (!bot) return json(res, 404, { error: "no such bot" });
      if (!perPerson || ownId) store.patchTask(bot.id, selected.threadId, { modelSelection: undefined });
      return json(res, 200, { bot: wireBot(bot) });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/read$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const current = requestedTaskBot(m[1], body?.threadId);
      // "seen": the conversation is only on screen. A mark the person made with it open holds against that.
      if (body?.reason === "seen" && (deps.personHeldUnread?.(auth, current.threadId) ??
        stillHeldUnread(store.activePath(current.threadId), store.taskByThread(current.id, current.threadId)?.heldUnread, store.messagesFor(current.threadId)))) {
        return json(res, 200, { bot: wireBot(store.bot(current.id)!) });
      }
      sawThread(current.threadId);
      deps.threadRead?.(auth, current.threadId);
      if (deps.personMarkThread?.(auth, current.threadId, false)) {
        readThreadNotifications(current.threadId, broadcast, notificationListed(auth));
        return json(res, 200, { bot: wireBot(store.bot(current.id)!) });
      }
      const task = store.taskByThread(current.id, current.threadId), cursor = readCursor(current.threadId);
      const changed = Boolean(task?.unread) || task?.heldUnread !== undefined || (cursor.lastReadMessageId !== undefined && task?.lastReadMessageId !== cursor.lastReadMessageId);
      if (changed) store.patchTask(current.id, current.threadId, { unread: false, ...cursor });
      readThreadNotifications(current.threadId, broadcast, notificationListed(auth));
      const visible = wireBot(store.bot(current.id)!);
      if (changed) broadcast({ kind: "bot", bot: visible });
      return json(res, 200, { bot: visible });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/command-allowlist(?:\/([\w-]+))?$/);
    if (m && ["GET", "POST", "DELETE"].includes(method)) {
      if (!canManageCommandAllowlist(auth)) return json(res, 403, { error: "Only the owner or an admin can manage command permissions." });
      const bot = requestedTaskBot(m[1], url.searchParams.get("threadId") ?? undefined);
      // Security: where a bot works is its setup, which only who may edit it sees, whatever else they may do.
      const answer = (): CommandAllowlistResponse => {
        const whole = commandAllowlistResponse(bot);
        return deps.levelOf(auth, bot.id) === "edit" ? whole
          : { ...whole, rules: whole.rules.map((rule) => ({ ...rule, cwd: "" })), context: { ...whole.context, cwd: null } };
      };
      if (method === "GET" && !m[2]) return json(res, 200, answer());
      if (method === "POST" && !m[2]) {
        const candidate = commandAllowlistCandidate(await readBody(req));
        if (!candidate) return json(res, 400, { error: "Enter an exact command without secret values, an absolute working folder, and a provider." });
        const instance = registry.get(candidate.providerInstanceId);
        if (!instance || !COMMAND_ALLOWLIST_DRIVERS.has(instance.driverKind)) {
          return json(res, 400, { error: "This provider does not supply structured command approvals." });
        }
        commandAllowlist.add(bot.id, candidate);
        return json(res, 200, answer());
      }
      if (method === "DELETE" && m[2]) {
        commandAllowlist.remove(bot.id, m[2]);
        return json(res, 200, answer());
      }
      return json(res, 405, { error: "Unsupported command allowlist operation" });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/always-allow$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const allowKey = typeof body.allowKey === "string" ? body.allowKey : "";
      const bot = requestedTaskBot(m[1], body.threadId);
      if (!allowKey) return json(res, 400, { error: "allowKey required" });
      const pending = store.messagesFor(bot.threadId).find((message) =>
        message.card?.requestId &&
        !message.card.answered &&
        message.card.dismissed !== true &&
        message.card.allowKey === allowKey
      );
      if (!pending) {
        return json(res, 409, { error: "that grant is not on a pending approval for this bot" });
      }
      // A standing grant is an approval: only those who may approve the card may remember it.
      const refusal = cardAnswerRefusal(auth, bot.threadId, pending.card!.requestId!, "allow");
      if (refusal) return json(res, 403, refusalText(refusal));
      const own = deps.ownGrant?.(auth, bot.id, allowKey);
      if (own) {
        if (own.status === 403) return json(res, 403, { error: "that grant is not yours to give" });
        if (own.status === 400) return json(res, 400, userError("serverError.bot.alwaysAllowFull", { max: MAX_ALWAYS_ALLOW }));
        return json(res, 200, { bot: wireBot(store.bot(bot.id)!) });
      }
      // Security: the list is the bot's and answers everyone's turns. From who cannot edit the bot, "always" is this once:
      // nothing is saved, and the card is still theirs to allow.
      if (deps.levelOf(auth, bot.id) !== "edit") return json(res, 200, { bot: wireBot(store.bot(bot.id)!) });
      const live = directTurnBots.get(bot.threadId);
      const botAllow = withAlwaysAllowKey(store.bot(bot.id)!.alwaysAllow, allowKey);
      const taskAllow = withAlwaysAllowKey(bot.alwaysAllow, allowKey);
      const liveAllow = live ? withAlwaysAllowKey(live.alwaysAllow, allowKey) : null;
      if (!botAllow || !taskAllow || (live && !liveAllow)) {
        return json(res, 400, userError("serverError.bot.alwaysAllowFull", { max: MAX_ALWAYS_ALLOW }));
      }
      store.patchBot(bot.id, { alwaysAllow: botAllow });
      store.patchTask(bot.id, bot.threadId, { alwaysAllow: taskAllow });
      if (live && liveAllow) live.alwaysAllow = liveAllow;
      const updated = store.bot(bot.id)!;
      const visible = wireBot(updated);
      broadcast({ kind: "bot", bot: visible });
      return json(res, 200, { bot: visible });
    }
    return PASS;
  };
}
