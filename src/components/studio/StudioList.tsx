import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, MoreHorizontal, Settings, UserPlus, Users } from "lucide-react";
import { BotAvatar, InitialsAvatar } from "@/components/Avatar";
import { botShowsUnread } from "@/lib/bot-unread";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { profileInitials } from "@/lib/profile-name";
import { heldOf, mascotOf } from "@/lib/studio/bot-state";
import { openedForList, structureOf } from "@/lib/studio/detail";
import { markedPlaces } from "@/lib/studio/marks";
import type { OpenedChoice } from "@/lib/studio/opened";
import { branchTo } from "@/lib/studio/search";
import type { StudioTree, TreeNode } from "@/lib/studio/tree";
import type { StudioView } from "../../../shared/studio";
import type { BotShow } from "./BotNode";
import { BotStateMark } from "./BotStateMark";
import { BranchNote } from "./BranchNote";
import { channelState } from "./channels/channel-words";
import type { Asked } from "./BotAsk";
import { askWord, changedWord } from "./ChangeMark";
import { NodeMenu } from "./NodeMenu";
import { NewPersonModal } from "./people/NewPersonModal";
import { linkChoices } from "./use-link-drag";
import { linksFrom } from "@/lib/studio/link-drag";
import { standingOfEvent } from "../../../shared/channel-standing";
import type { StudioMoves } from "./StudioMoves";
import { howManyPeople, personNote } from "./person-words";
import { NODE_NOTE } from "./StudioNodeFrame";
import type { PeopleActions } from "./UnitMenu";
import type { StudioTarget } from "./use-tree-keys";

const ROW = "flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-start text-ink";
const NAME = "truncate text-[15px] leading-5";

function Unread() {
  return <span className="shrink-0"><span aria-hidden className="block size-2 rounded-full bg-accent" /><span className="sr-only">{t("studio.list.unread")}</span></span>;
}

/** The organisation as a list by team: the same tree, choices and words as the map, for a narrow screen, for reading in
 * order and for a screen reader. What a bot has stays on the map. */
export function StudioList({ view, tree: whole, bots, person, choice, onChoice, chosen, goTo, activating, moves, onChoose, onConfigure, marked, people, botAsked }: {
  /** Where a request of a bot would act. */
  botAsked?: Asked | null;
  view: StudioView;
  /** The whole tree. */
  tree: StudioTree;
  bots: ReadonlyMap<string, BotShow>;
  person?: string;
  choice: OpenedChoice;
  onChoice: (choice: OpenedChoice) => void;
  /** The keys selected, or the bot whose conversation is open. */
  chosen: readonly string[];
  /** The place to show and give the focus to, once for each new object. */
  goTo?: StudioTarget;
  /** What activates a unit being put together; nothing for one that may not be. */
  activating?: (id: string) => (() => void) | undefined;
  /** Left out, nothing is linked from here. */
  moves?: StudioMoves;
  /** A press on a bot. */
  onChoose: (node: TreeNode) => void;
  /** Asked from a bot's row menu; left out, the row offers no such thing. */
  onConfigure?: (node: TreeNode) => void;
  /** The ids of the nodes a bot just changed for this person. */
  marked?: ReadonlySet<string>;
  /** Who may invite somebody: the list offers it at its top, since a narrow screen has no menu of the company. */
  people?: PeopleActions;
}) {
  const advanced = useAdvancedMode(), list = useRef<HTMLUListElement>(null);
  const tree = useMemo(() => structureOf(whole, advanced), [whole, advanced]);
  const opened = useMemo(() => openedForList(whole, { advanced, choice, person }), [whole, advanced, choice, person]);
  const states = useMemo(() => new Map(view.nodes.map(({ id, state }) => [id, state])), [view]);
  const held = useMemo(() => new Map(view.nodes.flatMap(({ id, state }) => { const why = heldOf(state); return why ? [[id, why] as const] : []; })), [view]);
  /** The bots in each branch, once each. */
  const inside = useMemo(() => {
    const found = new Map<string, Set<string>>();
    for (const { key, id, kind } of tree.nodes.values()) if (kind === "bot") for (const above of branchTo(tree, key)) found.set(above, (found.get(above) ?? new Set()).add(id));
    return found;
  }, [tree]);

  const wantedAt = useMemo(() => markedPlaces(tree, (key) => key !== tree.root && branchTo(tree, key).every((above) => above === tree.root || opened.has(above) || tree.nodes.get(above)!.kind === "bot"), botAsked?.nodes ?? []), [tree, opened, botAsked]);
  // Where a request is told, what changed is not (StudioTreeView).
  const places = useMemo(() => new Map([...markedPlaces(tree, (key) => key !== tree.root && branchTo(tree, key).every((above) => above === tree.root || opened.has(above) || tree.nodes.get(above)!.kind === "bot"), marked ?? [])].filter(([key]) => !wantedAt.has(key))), [tree, opened, marked, wantedAt]);
  const mark = (key: string) => {
    const place = places.get(key), word = wantedAt.has(key) ? askWord(botAsked!.waiting ? "waiting" : "preview") : place && changedWord(place);
    return word && <span className={cn("block font-semibold text-accent-text", NODE_NOTE)}>{word}</span>;
  };
  const changed = (key: string) => { const place = places.get(key); return place && (place.own ? "own" : "inside"); };
  // Not a ring: the project has a colour named `inset`, which `ring-inset` would paint it with.
  const ringed = (key: string) => places.has(key) && "outline-2 -outline-offset-2 outline-accent";

  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (!goTo || !("key" in goTo) || !tree.nodes.has(goTo.key)) return;
    wanted.current = goTo.key;
    const shut = branchTo(tree, goTo.key).filter((key) => !opened.has(key));
    if (shut.length) onChoice(new Map([...choice, ...shut.map((key) => [key, true] as const)]));
    // Once for each place asked for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goTo]);
  useEffect(() => {
    const row = wanted.current === null ? undefined : [...list.current!.querySelectorAll<HTMLElement>("[data-studio-row]")].find(({ dataset }) => dataset.key === wanted.current);
    if (!row) return;
    wanted.current = null;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "center" });
  });

  /** Who may do something on a node has its menu here too: the list has no line to pull. */
  const able = useMemo(() => new Set(view.nodes.flatMap(({ id, can }) => (can.some(({ allowed }) => allowed) ? [id] : []))), [view]);
  const [menu, setMenu] = useState<{ node: TreeNode; at: { left: number; top: number } } | null>(null);
  const links = (id: string) => moves !== undefined && linksFrom(view, id) && able.has(id);
  const configures = ({ id, kind }: TreeNode) => kind === "bot" && onConfigure !== undefined && bots.has(id);
  const actions = (node: TreeNode) => (links(node.id) || configures(node)) && <button type="button" aria-haspopup="menu" aria-label={t("studio.actionsOf", { name: node.name })} title={t("studio.actionsOf", { name: node.name })}
    onClick={(event) => { const { left, bottom } = event.currentTarget.getBoundingClientRect(); setMenu({ node: tree.nodes.get(tree.places.get(node.id)![0]!)!, at: { left, top: bottom + 4 } }); }}
    className="ui-button ui-button-sm shrink-0 touch:min-h-10"><MoreHorizontal size={16} aria-hidden /></button>;

  const invites = view.nodes.some(({ id }) => people?.invites(id));
  const [inviting, setInviting] = useState(false);

  const unread = (id: string) => { const bot = bots.get(id)?.bot; return bot !== undefined && botShowsUnread(bot); };
  const botRow = (node: TreeNode) => {
    const { key, id, name } = node, { bot, state, line, target }: BotShow = bots.get(id) ?? { state: held.get(id) ?? "ready" };
    return <button type="button" data-studio-row data-key={key} data-studio-changed={changed(key)} aria-current={chosen.includes(key) || undefined} onClick={() => onChoose(node)}
      className={cn(ROW, "hover:bg-ink/[0.06]", chosen.includes(key) && "bg-ink/[0.08]", target && "outline-2 -outline-offset-2 outline-accent", ringed(key))}>
      <BotAvatar {...(bot ? mascotOf(bot, state) : { bot: { id, name, color: "silver" } })} label="" size={36} surface="list" rest />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span title={name} className={cn(NAME, "font-medium")}><bdi>{name}</bdi></span>{unread(id) && <Unread />}</span>
        <BotStateMark state={state} word className={cn("flex", NODE_NOTE)} />
        {line && <span className={cn("block truncate text-ink-secondary", NODE_NOTE)}><bdi>{line}</bdi></span>}
        {mark(key)}
      </span>
    </button>;
  };
  const eventNote = (id: string) => {
    const one = view.nodes.find((node) => node.id === id);
    return `${t("studio.channels.event.kind")} · ${t(`studio.channels.standing.${standingOfEvent(one?.state ?? "", one?.why ?? null).standing}`)}`;
  };
  const branchRow = (node: TreeNode) => {
    const { key, id, kind, name, role, children } = node;
    const open = opened.has(key), within = [...inside.get(key) ?? []], Arrow = open ? ChevronDown : ChevronRight;
    const part = kind === "people" ? howManyPeople(children.length) : personNote(states.get(id), role);
    const face = <>
      <Arrow size={16} aria-hidden className={cn("shrink-0 text-ink-secondary", !open && "rtl:-scale-x-100", (!children.length || kind === "channel" || kind === "event-channel" || kind === "person") && "invisible")} />
      {kind === "person" && <InitialsAvatar initials={profileInitials({ name })} size={28} fontSize={12} className="bg-control text-[12px]" />}
      {kind === "people" && <Users size={20} aria-hidden className="mx-1 shrink-0 text-ink-secondary" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span title={name} className={cn(NAME, kind === "unit" && "font-semibold")}><bdi>{name}</bdi></span>{!open && within.some(unread) && <Unread />}</span>
        {kind === "person" || kind === "people" ? part && <span className={cn("block truncate text-ink-secondary", NODE_NOTE)}>{part}</span>
          : kind === "channel" ? <span className={cn("block truncate text-ink-secondary", NODE_NOTE)}>{channelState({ state: view.nodes.find((one) => one.id === id)?.state ?? "", why: undefined })}</span>
          : kind === "event-channel" ? <span className={cn("block truncate text-ink-secondary", NODE_NOTE)}>{eventNote(id)}</span>
          : <BranchNote bots={within.length} needing={within.filter((bot) => bots.get(bot)?.state === "needs-you").length} held={held.get(id)} />}
        {mark(key)}
      </span>
    </>;
    const activate = kind === "unit" ? activating?.(id) : undefined;
    // A channel and a person open from their row, so what is under them has a button of its own.
    const channel = kind === "channel" || kind === "event-channel", opens = channel || kind === "person";
    const row = opens ? <button type="button" data-studio-row data-key={key} data-studio-changed={changed(key)} aria-current={chosen.includes(key) || undefined} onClick={() => onChoose(node)} className={cn(ROW, "hover:bg-ink/[0.06]", ringed(key))}>{face}</button>
      : children.length ? <button type="button" data-studio-row data-key={key} data-studio-changed={changed(key)} aria-expanded={open} onClick={() => onChoice(new Map(choice).set(key, !open))} className={cn(ROW, "hover:bg-ink/[0.06]", ringed(key))}>{face}</button>
      : <div data-studio-row data-key={key} data-studio-changed={changed(key)} tabIndex={-1} className={cn(ROW, ringed(key))}>{face}</div>;
    const more = actions(node), under = opens && children.length > 0 && <button type="button" aria-expanded={open}
      aria-label={channel ? `${t("studio.groups.title")} · ${name}` : open ? t("studio.close", { name }) : t("studio.open", { name, count: children.length })} onClick={() => onChoice(new Map(choice).set(key, !open))}
      className="ui-button ui-button-sm shrink-0 touch:min-h-10"><Arrow size={16} aria-hidden className={cn(!open && "rtl:-scale-x-100")} /></button>;
    return activate || more || under ? <div className="flex items-center gap-2 pe-2">{row}{activate && <button type="button" onClick={activate} aria-label={t("studio.assembly.activateNamed", { name })} className="ui-button ui-button-sm shrink-0 touch:min-h-10">{t("studio.assembly.activate")}</button>}{under}{more}</div> : row;
  };
  const rows = (keys: readonly string[]) => keys.map((key) => {
    const node = tree.nodes.get(key)!, { kind, name, children } = node;
    return <li key={key}>
      {kind === "bot" ? (actions(node) ? <div className="flex items-center gap-2 pe-2">{botRow(node)}{actions(node)}</div> : botRow(node)) : branchRow(node)}
      {children.length > 0 && (kind === "bot" || opened.has(key)) && <ul aria-label={name} className="ps-5">{rows(children)}</ul>}
    </li>;
  });
  return <div data-studio-list className="size-full overflow-y-auto overscroll-contain">
    {invites && <div className="mx-auto flex w-full max-w-[720px] justify-end px-4 pt-2"><button type="button" onClick={() => setInviting(true)} className="ui-button ui-button-sm touch:min-h-10"><UserPlus size={16} aria-hidden />{t("studio.newPerson")}</button></div>}
    {/* The room at the end is for the button that writes to a bot, which floats over it. */}
    <ul ref={list} aria-label={t("studio.list.label")} className="mx-auto w-full max-w-[720px] px-2 pb-24 pt-2">{rows(tree.nodes.get(tree.root)!.children)}</ul>
    {menu && <NodeMenu at={menu.at} name={menu.node.name} actions={configures(menu.node) ? [{ icon: Settings, label: t("studio.configure"), onClick: () => onConfigure!(menu.node) }] : []}
      links={links(menu.node.id) ? () => linkChoices(whole, moves!, menu.node.id) : undefined} across={null} destinations={[]} onDrop={() => {}} onClose={() => setMenu(null)} />}
    {inviting && <NewPersonModal personOf={people?.personOf} onClose={() => setInviting(false)} />}
  </div>;
}
