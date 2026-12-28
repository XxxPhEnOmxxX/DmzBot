import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUp, MessageCircle, X } from "lucide-react";
import { MentionMenu, inMentionSections, unmatchedMention, type MentionChoice } from "@/components/MentionMenu";
import { MentionTextarea } from "@/components/MentionTextarea";
import { useMenuMotion } from "@/components/MenuMotion";
import { popoverClosesOnPointer } from "@/hooks/use-popover-dismiss";
import { canChat } from "@/lib/can-chat";
import { cn } from "@/lib/cn";
import { useViewerEmail } from "@/lib/default-bot";
import { useDraft } from "@/lib/drafts";
import { activeLocale, t } from "@/lib/i18n";
import { sentToSummary } from "@/lib/map-composer";
import { mentionChoicesForQuery, mentionQueryAt } from "@/lib/mentions";
import { imeComposing, sendsMessage, useSendKey } from "@/lib/send-key";
import { sendTarget, type SendTarget } from "@/lib/studio/send-target";
import { botsUnder, type StudioTree } from "@/lib/studio/tree";
import { api } from "@/state/api";
import type { Bot } from "@/state/store";
import { nodeId, parseNodeId } from "../../../shared/studio";
import type { BotShow } from "./BotNode";
import { SendSummary } from "./SendSummary";
import { useStudioSend } from "./use-studio-send";

type Place = { id: string; name: string };
type Team = { key: string; name: string; botIds: string[] };
const NOBODY: readonly string[] = [];

/** The button, the message bar and the summary of what was sent, over the map. `bots` are those given, with the ones the
 * message goes to marked; `close` is there while the bar is, for useEscapeLayers. */
export function useStudioTalk({ who, shown, chatOpen, tree, chosen, onTake, list, bots, above, onOpen }: {
  /** Whose the draft and the messages are. */
  who: string;
  /** The map is on the screen, not under the conversation. */
  shown: boolean;
  /** A conversation is open beside it: Escape is that conversation's, but for the bar's own field. */
  chatOpen: boolean;
  tree: StudioTree;
  /** The keys of the places selected. */
  chosen: readonly string[];
  /** Takes a place out of the selection, by node id. */
  onTake: (id: string) => void;
  list: readonly Bot[];
  bots: ReadonlyMap<string, BotShow>;
  /** Over the bar, on the same foot of the map. */
  above?: ReactNode;
  onOpen: (botId: string) => void;
}) {
  const [open, setOpen] = useState(false), [targets, setTargets] = useState(NOBODY);
  const sent = useStudioSend(who), opener = useRef<HTMLButtonElement>(null), back = useRef(false);
  // A node can be selected in more than one place.
  const places = useMemo(() => [...new Map(chosen.flatMap((key) => { const node = tree.nodes.get(key); return node ? [[node.id, { id: node.id, name: node.name }] as const] : []; })).values()], [tree, chosen]);
  const teams = useMemo(() => [...botsUnder(tree)].flatMap(([key, held]): Team[] => {
    const unit = tree.nodes.get(key)!;
    return unit.kind === "unit" ? [{ key, name: unit.name, botIds: [...held].flatMap((one) => parseNodeId(one)?.id ?? []) }] : [];
  }), [tree]);

  const close = useCallback(() => { back.current = true; setOpen(false); }, []);
  useEffect(() => {
    if (!open && back.current) opener.current?.focus();
    back.current = false;
  }, [open]);

  const { lit } = sent;
  const marked = useMemo(() => {
    if (!targets.length && !lit.size) return bots;
    const next = new Map(bots);
    for (const botId of new Set([...targets, ...lit.keys()])) {
      const key = nodeId("bot", botId), show = bots.get(key);
      if (show) next.set(key, { ...show, target: targets.includes(botId), sent: lit.get(botId) });
    }
    return next;
  }, [bots, targets, lit]);

  const talking = useMemo(() => { const talks = talkable(list); return places.filter(({ id }) => talks(id)); }, [places, list]);
  const [one, another] = talking.length ? talking : places;
  const label = !one ? t("studio.talk.open")
    : !another ? t(talking.length ? "studio.talk.to" : "studio.talk.about", { name: one.name })
    : talking.length ? t("studio.talk.toMany", { count: talking.length }) : t("studio.talk.aboutMany", { count: places.length });
  const element = <div className="pointer-events-none absolute inset-x-3.5 bottom-[18px] top-3 z-20 flex flex-col items-center justify-end gap-2 *:pointer-events-auto">
    {above}
    {sent.told && <div className="w-full max-w-[560px]"><SendSummary sends={sent.sends} bots={list} onAgain={sent.again} onOpen={onOpen} onClose={sent.close} /></div>}
    {open ? <StudioComposer draftId={`studio:${who}`} places={places} onTake={onTake} list={list} teams={teams} onTargets={setTargets} onClose={() => setOpen(false)} onLeave={close}
      onSend={(botIds, text) => { sent.send(botIds, list, text); if (botIds.length === 1) onOpen(botIds[0]!); }} />
      : <button ref={opener} type="button" data-studio-talk onClick={() => setOpen(true)} className="popover-surface flex h-10 max-w-[min(320px,100%)] items-center gap-2 rounded-full border border-hairline bg-menu px-4 text-[13px] font-medium text-ink hover:bg-menu-hover">
        <MessageCircle size={16} aria-hidden className="shrink-0" />
        <span className="truncate">{label}</span>
      </button>}
  </div>;
  return { bots: marked, open, close: open && shown && !chatOpen ? close : undefined, element };
}

/** Whether a node is a bot the person talks to. */
function talkable(list: readonly Bot[]): (id: string) => boolean {
  const ids = new Set(list.filter((bot) => !bot.hidden && canChat(bot)).map((bot) => nodeId("bot", bot.id)));
  return (id) => ids.has(id);
}

const listed = (names: readonly string[]) => new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(names);

/** Where the message goes, in words. */
function whereTo({ botIds, why, lead }: SendTarget, list: readonly Bot[]): string {
  const names = botIds.flatMap((id) => list.find((bot) => bot.id === id)?.name ?? []);
  if (!names.length) return t("studio.talk.nobody");
  if (lead) return t("mapComposer.willSendViaLead", { name: lead.name });
  if (names.length === 1) return t(why === "main" ? "studio.talk.goesToMain" : "studio.talk.goesTo", { name: names[0]! });
  const { names: some, more } = sentToSummary(names);
  return t("studio.talk.goesToMany", { names: some.join(", ") + (more ? ` ${t("mapComposer.andMore", { count: more })}` : "") });
}

function StudioComposer({ draftId, places, onTake, list, teams, onTargets, onClose, onLeave, onSend }: {
  draftId: string;
  places: readonly Place[];
  onTake: (id: string) => void;
  list: readonly Bot[];
  teams: readonly Team[];
  /** The bots it goes to as it is written. */
  onTargets: (botIds: readonly string[]) => void;
  onClose: () => void;
  /** Closes it by the keyboard, which goes back to the button. */
  onLeave: () => void;
  onSend: (botIds: readonly string[], text: string) => void;
}) {
  const viewer = useViewerEmail(), sendKey = useSendKey();
  const [text, setText] = useDraft(draftId), [caret, setCaret] = useState(text.length);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null), [highlight, setHighlight] = useState(0);
  const root = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), menu = useRef<HTMLDivElement>(null);

  const target = useMemo(() => sendTarget(text, places, list, viewer, { teams }), [text, places, list, viewer, teams]);
  const going = target.botIds.join(",");
  useEffect(() => { onTargets(going ? going.split(",") : NOBODY); }, [going, onTargets]);
  useEffect(() => () => onTargets(NOBODY), [onTargets]);

  useEffect(() => { const field = input.current!; field.focus(); field.setSelectionRange(field.value.length, field.value.length); }, []);
  const empty = useRef(true), leave = useRef(onClose);
  empty.current = !text.trim(); leave.current = onClose;
  useEffect(() => {
    const onDown = (event: PointerEvent) => { if (empty.current && popoverClosesOnPointer(event.target, root.current)) leave.current(); };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, []);

  const mention = mentionQueryAt(text, caret), asking = mention && mention.start !== dismissedAt ? mention : null;
  const pool = useMemo(() => {
    const bots = list.filter((bot) => !bot.hidden && canChat(bot)), ids = new Set(bots.map(({ id }) => id));
    const groups = teams.map(({ key, name, botIds }) => ({ id: `team:${key}`, name, team: { count: botIds.filter((id) => ids.has(id)).length } })).filter(({ team }) => team.count > 0);
    return [...(bots.length > 1 ? [{ id: "__everyone__", name: "everyone", all: { count: bots.length } }] : []), ...groups, ...bots.map((bot) => ({ id: bot.id, name: bot.name, bot }))] as MentionChoice[];
  }, [list, teams]);
  const peers = useMemo(() => pool.flatMap(({ name, all }) => (all ? [] : [{ name }])), [pool]);
  const choices = asking ? inMentionSections(mentionChoicesForQuery(pool, asking.query)) : [], picking = choices.length > 0;
  const unmatched = unmatchedMention(asking?.query, choices), motion = useMenuMotion(picking || unmatched !== null);
  useEffect(() => setHighlight(0), [asking?.start, asking?.query]);
  useEffect(() => { if (picking) menu.current?.querySelector<HTMLElement>(`[data-mention-index="${highlight}"]`)?.scrollIntoView({ block: "nearest" }); }, [highlight, picking]);

  const pick = (choice: MentionChoice | undefined) => {
    if (!mention || !choice) return;
    const at = mention.start + choice.name.length + 2;
    setText(`${text.slice(0, mention.start)}@${choice.name} ${text.slice(caret)}`);
    setCaret(at);
    setDismissedAt(mention.start);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(at, at); });
  };

  const message = text.trim(), canSend = message !== "" && target.botIds.length > 0;
  const send = async () => {
    if (!canSend) return;
    setText("");
    onClose();
    const { lead, about, words } = target;
    // Only the server knows a stop when it sees one. It has to arrive as it was written, and at every bot tagged: when
    // the server cannot say, the message goes as if it were one.
    const stop = lead || about.length
      ? await api<{ stop?: unknown }>("/api/stop-line", { method: "POST", body: JSON.stringify({ text: words }) }).then((answer) => answer.stop === true, () => null)
      : false;
    if (stop === false) return onSend(target.botIds, about.length ? `${t("studio.talk.aboutText", { names: listed(about) })}\n${message}` : message);
    const each = sendTarget(text, places, list, viewer, { teams, stop: true });
    onSend(each.botIds, stop && each.text ? each.text : message);
  };

  const take = (id: string) => { onTake(id); input.current?.focus(); };
  const chips = target.why === "tagged" ? [] : target.why === "main" ? places : places.filter(({ id }) => target.botIds.includes(parseNodeId(id)?.id ?? ""));
  const moved = (event: { target: EventTarget }) => setCaret((event.target as HTMLTextAreaElement).selectionStart ?? 0);
  const [stranger] = picking || unmatched !== null ? [] : target.unknown;
  return <div ref={root} data-studio-composer onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented && !imeComposing(event.nativeEvent)) { event.preventDefault(); onLeave(); } }}
    className="popover-surface relative w-full max-w-[560px] rounded-2xl border border-hairline bg-composer px-3 py-2">
    <MentionMenu listRef={menu} motion={motion} choices={choices} highlight={highlight} onPick={pick} onHighlight={setHighlight} unmatched={unmatched} />
    {chips.length > 0 && <div data-studio-about className="flex max-h-[104px] flex-wrap items-center gap-1.5 overflow-y-auto px-1 pb-1 text-[12px] leading-4 text-ink-secondary">
      {t(target.why === "selected" ? "studio.talk.chipTo" : "studio.talk.chipAbout")}
      {chips.map(({ id, name }) => <span key={id} className="flex min-w-0 max-w-full items-center rounded-full bg-ink/[0.08] ps-2.5 text-ink">
        <span title={name} className="truncate"><bdi>{name}</bdi></span>
        <button type="button" aria-label={t("studio.talk.takeOff", { name })} title={t("studio.talk.takeOff", { name })} onClick={() => take(id)}
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:text-ink touch:size-10"><X size={12} aria-hidden /></button>
      </span>)}
    </div>}
    <div className="flex items-end gap-2">
      <MentionTextarea inputRef={input} peers={peers} everyone aria-label={t("studio.talk.label")} placeholder={t("studio.talk.placeholder")} dir="auto" rows={1} value={text}
        className="block max-h-[9rem] min-h-6 w-full resize-none overflow-y-auto bg-transparent px-1 py-1 text-[15px] leading-6 placeholder:text-ink-secondary focus:outline-none"
        onChange={(event) => { setText(event.target.value); setCaret(event.target.selectionStart ?? event.target.value.length); setDismissedAt(null); }}
        onKeyUp={moved} onClick={moved}
        onKeyDown={(event) => {
          if (imeComposing(event.nativeEvent)) return;
          if (picking && (event.key === "ArrowDown" || event.key === "ArrowUp")) setHighlight((highlight + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length);
          else if (picking && (event.key === "Enter" || event.key === "Tab")) pick(choices[highlight]);
          else if (motion.shown && event.key === "Escape") setDismissedAt(asking!.start);
          else if (sendsMessage(event.nativeEvent, sendKey)) void send();
          else return;
          event.preventDefault();
        }} />
      <button type="button" data-studio-send onClick={() => void send()} disabled={!canSend} aria-label={t("chat.send")} title={t("chat.send")}
        className={cn("mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full touch:size-10", canSend ? "bg-accent text-accent-ink hover:brightness-110" : "bg-ink-secondary/30 text-white")}>
        <ArrowUp size={16} aria-hidden />
      </button>
    </div>
    <p role="status" className="px-1 pt-1 text-[12px] leading-4 text-ink-secondary">
      <span data-studio-goes-to>{whereTo(target, list)}</span>
      {stranger !== undefined && <span className="block">{t("composer.mention.noMatch", { name: stranger })}</span>}
    </p>
  </div>;
}
