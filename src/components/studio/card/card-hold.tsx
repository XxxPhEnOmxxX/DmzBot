import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { botOwner } from "../../../../shared/bot-owner";
import { configHidden } from "@/lib/bot-config-seen";
import { canChat } from "@/lib/can-chat";
import { t } from "@/lib/i18n";
import { useManagesBot } from "@/lib/use-manages-bot";
import { api } from "@/state/api";
import type { Action, Bot } from "@/state/store";
import { StoreSourceContext, type StoreSource } from "@/state/store-context";
import { useStoreActions, useStoreSelector } from "@/state/store-select";
import { personId, sameId, useTeamPeople } from "@/state/team-people";
import { draftField, type StudioConfig } from "../open/studio-config";
import { useBotField, type FieldPatch } from "../open/use-bot-field";

/** What this person is to the bot. `setsUp` is who the routes of its overview, prompt and history answer: its owner and
 * who manages it, not who only edits it. */
export interface CardWho { edits: boolean; uses: boolean; talks: boolean; manages: boolean; setsUp: boolean }

export function useCardWho(bot: Bot): CardWho {
  const manages = useManagesBot(bot) === true, team = useTeamPeople(), owner = botOwner(bot);
  const owns = bot.yourAccess === undefined || Boolean(owner && team?.me && sameId(owner, personId(team.me)));
  return { edits: !configHidden(bot), uses: bot.yourAccess !== "view", talks: canChat(bot), manages, setsUp: manages || owns };
}

export interface CardHold extends Pick<ReturnType<typeof useBotField>, "save" | "write" | "saving" | "below"> {
  bot: Bot;
  /** The id of its node, which its drafts are kept by. */
  node: string;
  config: StudioConfig;
  who: CardWho;
}
const Hold = createContext<CardHold | null>(null);
export function useCard(): CardHold {
  const hold = useContext(Hold);
  if (!hold) throw new Error("only inside a BotCard");
  return hold;
}

/** The row that shows each field the reused settings change, and what its absence stands for where null is not taken. */
const FIELDS: Readonly<Record<string, readonly [row: string, absent?: FieldPatch]>> = {
  replyStyle: ["style", { replyStyle: "default" }], checkWork: ["check"], lightPeerTurns: ["light", { lightPeerTurns: false }],
  imageModelSelection: ["image"],
  computer: ["where"], cloudBackend: ["cloud", { cloudBackend: "box" }], autoStartVps: ["cloud", { autoStartVps: false }], browser: ["browser", { browser: true }], recordBrowserSteps: ["browser", { recordBrowserSteps: false }],
  toolsOff: ["capabilities"], toolsOn: ["capabilities"], capabilityProfile: ["capabilities"], memoryEnabled: ["capabilities", { memoryEnabled: true }], xResearch: ["capabilities", { xResearch: true }],
  voice: ["voice", { voice: "" }], voicePlaybackRate: ["voice"], speakReplies: ["voice", { speakReplies: false }], voiceNotes: ["voice", { voiceNotes: true }], voiceNoteEveryReply: ["voice"], liveVoice: ["live"], liveOverride: ["service"],
  cacheKeepWarm: ["cache"], fallback: ["fallback", { fallback: [] }],
};
// The conversations with a model of their own keep it: the card is about the bot, and says how many they are.
const KEEP = { keepThreadModels: true } as const;

/** The card of one bot. The settings it shares with the bot's window write through the store; in here their changes go by
 * the bot's route instead, to say on the row what came of them and to be undone. */
export function CardHolder({ bot, node, config, children }: { bot: Bot; node: string; config: StudioConfig; children: ReactNode }) {
  const { save, write, saving, below } = useBotField(bot.id, config.drafts), who = useCardWho(bot);
  // With one line for each person the bot's model is the line's: one it had of its own would leave the choice with no effect.
  const oneLine = useStoreSelector((state) => state.config?.features?.singleLine === true), line = oneLine && who.talks ? bot.mainThreadId : undefined;
  const lineTask = bot.tasks?.find(({ threadId }) => threadId === line), own = lineTask?.followsBotModel === false ? lineTask.modelSelection : undefined;
  const source = useStoreActions() as StoreSource, { dispatch } = source;
  const send = useCallback((action: Action) => {
    if (action.type === "setModel" && action.botId === bot.id) {
      const now = bot.modelSelection, { selection } = action, at = selection.instanceId === now.instanceId && selection.model === now.model ? "effort" : "model";
      return void save({ modelSelection: selection }, { at, said: t("common.saved"), along: line ? { threadId: line } : KEEP,
        ...(line && own && { putBack: () => api(`/api/bots/${encodeURIComponent(bot.id)}/tasks/${encodeURIComponent(line)}`, { method: "PATCH", body: JSON.stringify({ modelSelection: own }) }) }) });
    }
    if (action.type === "updateBot" && action.botId === bot.id) {
      // Several at once are one choice, told on the row of the first.
      const names = Object.keys(action.patch), known = names.every((name) => Object.hasOwn(FIELDS, name)) ? names.map((name) => FIELDS[name]!) : [];
      if (known.length) return void save(action.patch as FieldPatch, { at: known[0]![0], said: t("common.saved"), absent: Object.assign({}, ...known.map(([, absent]) => absent)) });
    }
    dispatch(action);
  }, [bot.id, bot.modelSelection, line, own, save, dispatch]);
  const inside = useMemo<StoreSource>(() => ({ ...source, dispatch: send }), [source, send]);
  return <Hold.Provider value={{ bot, node, config, who, save, write, saving, below }}><StoreSourceContext.Provider value={inside}>{children}</StoreSourceContext.Provider></Hold.Provider>;
}

/** The text of a field typed and not saved, or null. */
export function useCardDraft(name: string) {
  const { node, config: { drafts } } = useCard(), field = draftField("card", name);
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(node, field));
  return { field, draft, type: (text: string, base: string) => drafts.set(node, field, { text, base: draft?.base ?? base }), drop: () => drafts.clear(node, field) };
}
