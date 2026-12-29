import { useCallback, useEffect, useMemo, useState } from "react";
import { MoreHorizontal, Plus, PowerOff, RotateCcw, Trash2, Users } from "lucide-react";
import type { StudioItem } from "../../../../shared/studio";
import { botOwner } from "../../../../shared/bot-owner";
import { skillsLibraryEnabled } from "@/lib/feature-flags";
import { useFeature } from "@/lib/use-feature";
import { intlLocale, t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { api } from "@/state/api";
import type { Bot } from "@/state/store";
import { sameFields, useStoreSelector } from "@/state/store-select";
import { useYourBot } from "@/state/team-people";
import { canUseOnAllBots, inFolder, onAllBots, skillRemoval, type ManagedSkill } from "../../bot-settings/use-managed-skills";
import { LoadFailed, Loading } from "../../LoadFailed";
import { SavedWorkflowsCard } from "../../skill-burger/SavedWorkflowsCard";
import { NodeMenu } from "../NodeMenu";
import { FieldNotice } from "../open/FieldNotice";
import { InlinePreview } from "../open/InlinePreview";
import { ItemRow } from "../open/ItemRow";
import { isOut } from "../open/item-words";
import { useItemChanges } from "../open/use-item-changes";
import type { NodeAction } from "../UnitMenu";
import { AddSkillModal } from "./AddSkillModal";
import { itemsOf, missingOf, useNodeBot, useTurnsEnded, waitingOf, type NodeBody } from "./body";
import { SkillCard } from "./SkillCard";
import { useWideSkill } from "./use-wide-skill";

interface Known { skills: ReadonlyMap<string, ManagedSkill>; staged: number }

/** What the bot's own route says of its skills, read again whenever `stamp` is another; the last answer stays meanwhile. */
function useBotSkills(bot: string, stamp: string) {
  const [read, setRead] = useState<{ bot: string; known: Known | null; failed: boolean }>({ bot, known: null, failed: false }), [tries, setTries] = useState(0);
  useEffect(() => {
    let left = false;
    api<{ skills?: ManagedSkill[]; library?: ManagedSkill[]; staged?: unknown[] }>(`/api/bots/${encodeURIComponent(bot)}/skills`).then(({ skills = [], library = [], staged = [] }) => {
      if (!left) setRead({ bot, failed: false, known: { staged: staged.length, skills: new Map([...library.map((one) => ({ ...one, origin: "library" as const })), ...skills].map((one) => [one.name, one])) } });
    }, () => { if (!left) setRead((now) => ({ bot, failed: true, known: now.bot === bot ? now.known : null })); });
    return () => { left = true; };
  }, [bot, stamp, tries]);
  const again = useCallback(() => setTries((now) => now + 1), []);
  return { known: read.bot === bot ? read.known : null, failed: read.bot === bot && read.failed, again };
}

/** Why one that stopped being used is listed so, and for an archived one what is left to have it in use. */
function curationNote({ curation, enabled }: ManagedSkill): string | null {
  if (!curation) return null;
  const days = curation.workDays;
  if (curation.state === "idle") return t("studio.skills.idle", { days });
  const date = new Date(curation.since).toLocaleDateString(intlLocale(), { month: "long", day: "numeric" });
  return enabled ? t("studio.skills.archived", { date, days }) : t("studio.skills.archivedOff", { date, days });
}

export function SkillsNode(props: NodeBody) {
  const bot = useNodeBot(props.bot);
  return bot ? <Skills {...props} own={bot} /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.field.gone")}</p>;
}

function Skills({ bot: node, view, hold, stale, reload, own: bot }: NodeBody & { own: Bot }) {
  const { bots, config } = useStoreSelector((state) => ({ bots: state.bots, config: state.config }), sameFields);
  const ended = useTurnsEnded(Boolean(bot.busy), reload), { known, failed, again } = useBotSkills(bot.id, `${view.version}:${ended}`);
  const library = useCan("server.manage") !== false, everyBot = useCan("bots.manage") !== false, yours = useYourBot(bot), burgers = useFeature("skillBurger");
  const changed = useCallback(() => { again(); reload(); }, [again, reload]);
  const changes = useItemChanges({ hold }), wide = useWideSkill({ hold, changed });
  const [reading, setReading] = useState<string | null>(null), [menu, setMenu] = useState<{ skill: string; at: { left: number; top: number } } | null>(null), [adding, setAdding] = useState(false);

  const items = useMemo(() => {
    const last = (name: string) => Number(known?.skills.get(name)?.curation?.state === "archived");
    return itemsOf(view, node, "skills").toSorted((one, other) => last(one.name) - last(other.name) || one.name.localeCompare(other.name));
  }, [view, node, known]);
  const others = useMemo(() => { const owner = botOwner(bot); return bots.filter((one) => one.id !== bot.id && owner !== null && botOwner(one) === owner).length; }, [bots, bot]);
  /** One the library has off, or gave to this bot alone, has only the library's switch, which is every bot's. */
  const isWide = (item: StudioItem, skill: ManagedSkill | undefined): boolean => skill?.origin === "library" && item.origin.kind !== "blocked" && (skill.via === "assigned" || !skill.enabled);

  const actionsOf = (item: StudioItem, skill: ManagedSkill): NodeAction[] => {
    if (item.origin.kind === "blocked" || inFolder(skill)) return [];
    const { name } = skill, removal = (label: string, everywhere = false): NodeAction => ({ icon: Trash2, label, onClick: () => {
      const { ask, path } = skillRemoval(bot.id, skill, everywhere);
      if (window.confirm(ask)) wide.remove(name, path);
    } });
    if (onAllBots(skill)) return yours ? [removal(t("studio.skills.removeYours"))] : [];
    // What the group or the library passes on leaves this bot by the switch.
    if (skill.origin === "library" && skill.via !== "assigned") return library && skill.enabled ? [{ icon: PowerOff, label: t("studio.skills.offAll"), onClick: () => wide.turnOff(name) }] : [];
    const restores = skill.curation?.state === "archived" && item.can.some(({ op, allowed }) => op === "set_bot_skill" && allowed);
    return [
      ...(restores ? [{ icon: RotateCcw, label: t("studio.skills.restore"), onClick: () => wide.restore(bot.id, name) }] : []),
      ...(canUseOnAllBots(skill) ? [{ icon: Users, label: t("skills.allBots.use"), onClick: () => wide.askYours(bot.id, name, others) }] : []),
      removal(t("studio.skills.remove")),
      ...(skill.origin === "imported" && everyBot ? [removal(t("studio.skills.removeEverywhere"), true)] : []),
    ];
  };

  const rowOf = (item: StudioItem) => {
    const skill = known?.skills.get(item.name), reaches = isWide(item, skill), { onBlock, busy, below } = changes(item);
    const asked = wide.asking?.skill === item.name ? wide.asking : null, said = wide.notice?.skill === item.name ? wide.notice : null;
    const block = !skill || !onBlock ? undefined : (blocked: boolean) => {
      wide.dismiss(); wide.cancel();
      if (!reaches) onBlock(blocked); else if (blocked) wide.turnOff(item.name); else wide.askOn(item.name);
    };
    const shown: StudioItem = reaches ? { ...item, can: [{ op: "set_bot_skill", allowed: library, ...(library ? {} : { reason: "server.manage" }) }] } : item;
    // One the bot refused is not the bot's to read any more, only the library's.
    const readable = skill && (item.origin.kind !== "blocked" || library), actions = skill ? actionsOf(item, skill) : [];
    const note = (skill && curationNote(skill)) ?? (reaches && library ? t("studio.skills.everyBot") : skill?.origin === "native" ? t("skills.origin.native") : skill?.origin === "project" ? t("skills.origin.project")
      : skill?.enabled && skill.listed === false ? t("skills.foundWhenNeeded") : null);
    const opened = menu?.skill === item.name && actions.length > 0;
    return <ItemRow key={item.id} item={shown} from={view.nodes.find(({ id }) => id === item.origin.from)?.name} note={note} busy={busy || asked?.sending || said?.sending}
      label={reaches ? t("studio.skills.everyBotSwitch", { name: item.name }) : undefined} onBlock={block} onOpen={readable ? () => setReading(item.name) : undefined}
      menu={actions.length > 0 && <>
        <button type="button" aria-haspopup="menu" aria-expanded={opened} aria-label={t("studio.actionsOf", { name: item.name })} title={t("studio.actionsOf", { name: item.name })}
          onClick={({ currentTarget }) => { const { left, bottom } = currentTarget.getBoundingClientRect(); setMenu({ skill: item.name, at: { left, top: bottom + 4 } }); }}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><MoreHorizontal size={16} aria-hidden /></button>
        {opened && <NodeMenu at={menu.at} name={item.name} across={null} destinations={[]} actions={actions} onDrop={() => {}} onClose={() => setMenu(null)} />}
      </>}
      below={asked ? <InlinePreview title={asked.title} preview={asked.preview} error={asked.error} sending={asked.sending} onApply={wide.apply} onCancel={wide.cancel} />
        : said ? <FieldNotice key={said.key} text={said.text} failed={said.failed} sending={said.sending} onUndo={said.undo && (() => wide.undo(said))} onDone={wide.dismiss} /> : below} />;
  };

  const read = reading === null ? undefined : known?.skills.get(reading), readItem = items.find(({ name }) => name === reading);
  const turnOn = (item: StudioItem, skill: ManagedSkill): (() => void) | undefined => {
    if (!isOut(item)) return undefined;
    if (isWide(item, skill)) return library ? () => wide.askOn(item.name) : undefined;
    const { onBlock } = changes(item);
    return item.can.some(({ op, allowed }) => op === "set_bot_skill" && allowed) && onBlock ? () => onBlock(false) : undefined;
  };
  const waiting = waitingOf(view, node, "skills"), missing = missingOf(view, "skills") || (waiting && stale);
  return <>
    {missing && <LoadFailed text={t("studio.missing")} onRetry={reload} className="border-b border-hairline p-3" />}
    {failed && <LoadFailed text={t("studio.missing")} onRetry={again} className="border-b border-hairline p-3" />}
    <ul className="divide-y divide-hairline">{items.map(rowOf)}</ul>
    {waiting && !missing && <Loading data-studio-waiting="" className="p-3" />}
    {!items.length && !waiting && !missing && <p className="p-3 text-[13px] text-ink-secondary">{t("studio.skills.none")}</p>}
    {known && known.staged > 0 && <p className="border-t border-hairline px-3 py-2 text-[12px] leading-4 text-warning">{known.staged === 1 ? t("skills.stagedOne") : t("skills.stagedMany", { count: known.staged })}</p>}
    {bot.busy && <p className="border-t border-hairline px-3 py-2 text-[12px] leading-4 text-ink-secondary">{t("botAccess.nextTurn")}</p>}
    <div className="border-t border-hairline p-3"><button type="button" className="ui-button ui-button-sm" onClick={() => setAdding(true)}><Plus size={14} aria-hidden />{t("studio.skills.add")}</button></div>
    {burgers && <div className="border-t border-hairline p-3 empty:hidden"><SavedWorkflowsCard botId={bot.id} threadId={bot.threadId} /></div>}
    {read && readItem && <SkillCard key={read.name} skill={read} path={readItem.origin.kind === "blocked" ? `/api/skills-library/${encodeURIComponent(read.name)}` : `/api/bots/${encodeURIComponent(bot.id)}/skills/${encodeURIComponent(read.name)}`}
      onTurnOn={turnOn(readItem, read)} onClose={() => setReading(null)} />}
    {adding && <AddSkillModal bot={bot} libraryOn={skillsLibraryEnabled(config)} onAdded={changed} onClose={() => setAdding(false)} />}
  </>;
}
