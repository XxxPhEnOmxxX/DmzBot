import type { ComputerControl, ControlSnapshot } from "../computer-control.ts";
import type { BotRecord } from "../store.ts";
import type { Surface } from "../surface.ts";
import { teamComputerOwner } from "../team-computers.ts";

export interface SharedVmControlDeps {
  control: Pick<ComputerControl, "snapshot" | "takeSequence" | "lastTake" | "release" | "releaseLease" | "ownsLease" | "heldBy" | "beat" | "forgetBot">;
  store: { readonly bots: BotRecord[]; bot(id: string): BotRecord | null };
  /** The bot a conversation runs with: its running turn's settings, else the stored bot. */
  botForThread(botId: string, threadId: string): BotRecord | null;
  /** The settings each running direct turn uses, by conversation. */
  turnBots: Pick<ReadonlyMap<string, BotRecord>, "entries">;
  /** The team cloud computer each conversation's running turn holds, by conversation. */
  teamTurns: Pick<ReadonlyMap<string, { computerId: string; botId: string }>, "get" | "values">;
  /** The id of the team cloud computer the bot inherits. */
  teamComputer(bot: BotRecord): string | undefined;
}

/** Where a person's hold on a bot's computer lives, and what reads it: one key resolution for every person's path. */
export function createSharedVmControl(deps: SharedVmControlDeps) {
  const { control, store } = deps;

  /** The team cloud computer a conversation's hold lands on: its running team turn's, else the one the bot inherits. */
  const teamKey = (bot: BotRecord, threadId?: string): string | undefined => {
    const team = threadId ? deps.teamTurns.get(threadId) : undefined;
    if (team?.botId === bot.id) return teamComputerOwner(team.computerId);
    const inherited = deps.teamComputer(bot);
    return inherited ? teamComputerOwner(inherited) : undefined;
  };
  /** The team's cloud computer, else the bot's own key. Without a conversation it follows the bot's default place. */
  const keyFor = (bot: BotRecord, threadId?: string): string => teamKey(bot, threadId) ?? bot.id;

  /** Its own key first, then every key a take through its panels or a gate of its turns can land on, so no panel is told less
   * than its own hold. */
  const botKeys = (bot: BotRecord): string[] => {
    const keys = [bot.id, keyFor(bot)];
    for (const [threadId, turnBot] of deps.turnBots.entries()) if (turnBot.id === bot.id) keys.push(keyFor(turnBot, threadId), keyFor(turnBot));
    for (const turn of deps.teamTurns.values()) if (turn.botId === bot.id) keys.push(teamComputerOwner(turn.computerId));
    return [...new Set(keys)];
  };

  /** Held if any key is held, with the first sign-in plea on any of them, so a hold on one computer never hides a plea on another. */
  const merged = (keys: string[]): ControlSnapshot => {
    const snapshots = keys.map(key => control.snapshot(key));
    const held = snapshots.find(snapshot => snapshot.held);
    const pleading = snapshots.find(snapshot => snapshot.helpReason !== null);
    if (!held) return pleading ?? snapshots[0]!;
    return held.helpReason !== null || !pleading ? held : { ...held, helpReason: pleading.helpReason, help: pleading.help };
  };

  /** A hold taken without a conversation pauses every conversation of the bot, as a hold on its own key does. */
  const threadKeys = (botId: string, threadId?: string): string[] => {
    const bot = threadId ? deps.botForThread(botId, threadId) : store.bot(botId);
    return [...new Set([botId, ...(bot ? [keyFor(bot, threadId), keyFor(bot)] : [])])];
  };
  const snapshot = (botId: string, threadId?: string): ControlSnapshot => merged(threadKeys(botId, threadId));

  /** What a bot's panels and the bot list are told: the first of its keys held, else the first pleading, else its own. */
  const botSnapshot = (botId: string): ControlSnapshot => {
    const bot = store.bot(botId);
    return bot ? merged(botKeys(bot)) : control.snapshot(botId);
  };

  /** A team cloud computer serves several bots, so one bot's sign-in card must not hand it back from under another. */
  const sharedKey = (key: string): boolean => key.startsWith(teamComputerOwner(""));
  const membersOf = (key: string): string[] =>
    sharedKey(key) ? store.bots.filter(bot => botKeys(bot).includes(key)).map(bot => bot.id) : [key];

  /** The hold this lease owns: the key a take resolved may differ now, as places and team turns change. */
  const leaseHolder = (bot: BotRecord, threadId: string | undefined, lease: string): string => {
    const key = keyFor(bot, threadId);
    return control.ownsLease(key, lease) ? key : control.heldBy(lease) ?? key;
  };

  return {
    keyFor,
    /** The key a take or a hand-back without a lease holds: the conversation's own, or the bot's when a panel names a desktop. */
    holdKey: (bot: BotRecord, threadId: string | undefined, target?: string): string =>
      target === undefined ? keyFor(bot, threadId) : bot.id,
    snapshot,
    takeSequence: (): number => control.takeSequence(),
    /** The latest hold started on any key `snapshot` reads for this conversation, as a `takeSequence`. */
    lastTake: (botId: string, threadId?: string): number => Math.max(0, ...threadKeys(botId, threadId).map(key => control.lastTake(key))),
    membersOf,
    botSnapshot,
    /** A snapshot carrying the bot's sign-in plea as this viewer may see it: an answer never hides a plea the bot's frames
     * show, and never shows one from a conversation the viewer cannot see. */
    shown: <T extends ControlSnapshot>(snapshot: T, botId: string, hides: (threadId: string) => boolean): T => {
      const { helpReason, help } = botSnapshot(botId);
      const { help: _help, ...rest } = snapshot;
      return (help && hides(help.threadId) ? { ...rest, helpReason: null } : { ...rest, helpReason, ...(help ? { help } : {}) }) as T;
    },
    /** Deleting a bot a person's hold reaches would leave that hold to panels that may no longer exist. */
    deletionRefusal: (botId: string): string | null =>
      botSnapshot(botId).held ? "Hand back control of this bot's computer before deleting it" : null,
    sharedKey,
    signInKey: (bot: BotRecord, threadId: string, place: Surface): string => place === "browser" ? bot.id : keyFor(bot, threadId),
    keyMovesWhileHeld: (before: BotRecord, after: BotRecord): boolean =>
      keyFor(before) !== keyFor(after) && snapshot(before.id).held,
    release: (bot: BotRecord, threadId: string | undefined, lease: string) =>
      control.releaseLease(leaseHolder(bot, threadId, lease), lease),
    check: (bot: BotRecord, threadId: string | undefined, lease: string) => {
      const key = leaseHolder(bot, threadId, lease);
      return { ...control.snapshot(key), owned: control.beat(key, lease) };
    },
    /** Ends the bot's pleas once the bot is gone; a deletion that was cancelled leaves them. */
    botDeleted: (botId: string): void => {
      if (!store.bot(botId)) control.forgetBot(botId);
    },
  };
}
