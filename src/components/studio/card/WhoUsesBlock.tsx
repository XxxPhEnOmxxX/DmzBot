import { useCallback, useEffect, useState } from "react";
import { higherLevel, atLeast, type BotAccess } from "../../../../shared/bot-access";
import type { BotOperatorsView, OperatorKey, OperatorView } from "../../../../shared/bot-operators";
import { nodeId, type StudioPreview, type StudioView } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { NONE } from "@/lib/studio/change-api";
import { useOrgView } from "@/lib/use-org-view";
import { useCan } from "@/lib/use-permission";
import { api } from "@/state/api";
import type { Bot } from "@/state/store";
import { personId, sameId, useTeamPeople } from "@/state/team-people";
import { accessOfBot, saveAccess } from "../../bot-access/access";
import { OperatorsList, useShowsOperators } from "../../bot-access/OperatorsSection";
import { LEVEL_KEYS, PersonAccessSection, type AccessChoice } from "../../bot-settings/PersonAccessSection";
import { LoadFailed } from "../../LoadFailed";
import { Select } from "../../Select";
import { Switch } from "../../SettingsPrimitives";
import { FieldNotice } from "../open/FieldNotice";
import { InlinePreview } from "../open/InlinePreview";
import { NodeModal } from "../open/NodeModal";
import { useStudioChanges } from "../use-studio-changes";
import { CardBlock, CardRow } from "./CardRow";
import { useCard } from "./card-hold";

/** What is told of a change before the yes to it, when this page knows all of it. */
const told = (line: string): StudioPreview => ({ mark: "", confirm: true, lines: [line], shown: [], gains: [], losses: [], hidden: false, undoable: true });

export function WhoUsesBlock({ view, hold }: { view: StudioView; hold: () => () => void }) {
  const { bot, who } = useCard(), operators = useShowsOperators(bot);
  return <CardBlock id="who-uses" title={t("studio.card.whoUses")} rows={[
    who.edits && <PeopleRow key="people" />,
    !bot.defaultBot && <UnitRow key="unit" view={view} hold={hold} />,
    operators && <OperatorsRow key="operators" />,
  ]} />;
}

function PeopleRow() {
  const { bot } = useCard(), changes = useCan("bots.manage") === true, [open, setOpen] = useState(false), show = () => setOpen(true);
  const access = accessOfBot(bot), count = Object.keys(access.people).length, title = t("botSettings.personAccess.title");
  const said = [
    ...(access.everyone === "none" ? [] : [`${t("botSettings.personAccess.everyone")}: ${t(LEVEL_KEYS[access.everyone])}`]),
    ...(count ? [t(count === 1 ? "studio.card.people.one" : "studio.card.people.count", { count })] : []),
    ...(bot.unitShared ? [t("botSettings.personAccess.alsoGroup")] : []),
  ];
  return <>
    <CardRow id="people" label={title} value={said.join(" · ") || t("botSettings.personAccess.onlyOwner")} {...(changes ? { onEdit: show } : { onRead: show })} />
    {open && <NodeModal onClose={() => setOpen(false)} steps={[{ title, body: changes ? <ChangePeople /> : <ReadPeople bot={bot} /> }]} />}
  </>;
}

type AccessChange = (access: BotAccess) => BotAccess;

/** Giving someone more is shown first; giving less holds at once. */
function ChangePeople() {
  const { bot, write, saving, below } = useCard(), [asked, setAsked] = useState<{ change: AccessChange; choice: AccessChoice; sending: boolean } | null>(null);
  const spot = (at: string) => `people:${at}`;
  const read = async () => {
    const kept = (await api<{ bots: Bot[] }>("/api/bots?messages=0")).bots.find(({ id }) => id === bot.id);
    if (!kept) throw new Error(t("studio.field.gone"));
    return accessOfBot(kept);
  };
  // The list goes whole: over what is there now, for a change made while the question waited to stand.
  const keep = async (change: AccessChange, at: string) => write<BotAccess>({
    field: `${bot.id}:access`, to: change(await read().catch(() => accessOfBot(bot))), read,
    write: async (access) => accessOfBot(await saveAccess(bot.id, access)),
  }, { at: spot(at), said: t("common.saved") });
  const take = (change: AccessChange, choice: AccessChoice) => {
    if (choice.to !== choice.from && atLeast(choice.to, choice.from)) setAsked({ change, choice, sending: false });
    else { setAsked(null); void keep(change, choice.at); }
  };
  const apply = async () => {
    setAsked({ ...asked!, sending: true });
    await keep(asked!.change, asked!.choice.at);
    setAsked(null);
  };
  return <div className="[&_.bg-card:not([data-studio-inline-preview])]:border-0 [&_.bg-card:not([data-studio-inline-preview])]:bg-transparent [&_.bg-card:not([data-studio-inline-preview])]:p-0">
    <PersonAccessSection bot={bot} taker={{
      take, busy: asked?.sending === true || (asked !== null && saving(spot(asked.choice.at))),
      below: (at) => asked?.choice.at === at ? <InlinePreview key={asked.choice.to} title={t("studio.card.people.more")} sending={asked.sending} onApply={() => void apply()} onCancel={() => setAsked(null)}
        preview={told(t(at === "everyone" ? "studio.card.people.everyoneTo" : "studio.card.people.to", { name: asked.choice.name, bot: bot.name, from: t(LEVEL_KEYS[asked.choice.from]), to: t(LEVEL_KEYS[asked.choice.to]) }))} /> : below(spot(at)),
    }} />
  </div>;
}

/** The same list for who may not change it: only those who were given something. */
function ReadPeople({ bot }: { bot: Bot }) {
  const team = useTeamPeople(), access = accessOfBot(bot);
  const given = Object.entries(access.people).map(([key, level]) => {
    const person = team?.people.find((one) => sameId(personId(one), key));
    return { key, name: person?.name ?? (key.includes("@") ? key : t("studio.card.people.unlisted")), level: higherLevel(access.everyone, level) };
  }).toSorted((one, other) => one.name.localeCompare(other.name));
  return <div className="text-[13px] leading-[18px]">
    <p className="text-ink-secondary">{t("studio.card.people.read")}</p>
    {bot.unitShared && <p className="mt-2">{t("botSettings.personAccess.alsoGroup")}</p>}
    <ul className="mt-2 divide-y divide-hairline">
      {[{ key: "", name: t("botSettings.personAccess.everyone"), level: access.everyone }, ...given].map(({ key, name, level }) =>
        <li key={key} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate"><bdi>{name}</bdi></span><span className="shrink-0 text-ink-secondary">{t(LEVEL_KEYS[level])}</span></li>)}
    </ul>
  </div>;
}

function UnitRow({ view, hold }: { view: StudioView; hold: () => () => void }) {
  const { bot, node, who } = useCard(), org = useOrgView(who.manages), everyBot = useCan("bots.manage") === true;
  const { asking, notice, move, apply, cancel, undo, dismiss } = useStudioChanges({ hold });
  const own = org?.movable?.find(({ id }) => id === bot.id), label = t("studio.card.unit"), unitId = bot.unitId ?? "";
  const nameOf = (id: string) => (id ? org?.units.find((one) => one.id === id)?.name ?? view.nodes.find((one) => one.id === nodeId("unit", id))?.name ?? t("studio.card.unit.other") : t("studio.noUnit"));
  const choices = org?.units.filter(({ manages }) => manages) ?? [];
  if (!who.manages || !own || !choices.length) return <CardRow id="unit" label={label} value={nameOf(unitId)} />;
  const ask = (to: string, subgroups?: boolean) => move({ op: "move_bot", bot: bot.id, group: to || NONE, ...(subgroups !== undefined && { subgroups }) }, { node, unit: to ? nodeId("unit", to) : null });
  const below = org!.units.some(({ parentId }) => parentId === unitId && unitId !== ""), subgroups = own.subgroups === true;
  return <CardRow id="unit" label={label}>
    <Select variant="field" size="md" className="mt-1 w-full" aria-label={label} value={unitId} disabled={asking?.sending} onChange={(event) => ask(event.target.value)}>
      {(everyBot || !unitId) && <option value="">{t("studio.noUnit")}</option>}
      {unitId && !choices.some(({ id }) => id === unitId) && <option value={unitId} disabled>{nameOf(unitId)}</option>}
      {choices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </Select>
    {below && <div className="mt-2 flex items-center justify-between gap-3 text-[13px] leading-[18px]">
      <span>{t("studio.card.unit.below")}</span>
      <Switch checked={subgroups} aria-label={t("studio.card.unit.below")} aria-disabled={asking?.sending || undefined} onClick={() => ask(unitId, !subgroups)} />
    </div>}
    {asking ? <InlinePreview title={t("studio.card.unit.change")} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel} />
      : notice && <FieldNotice key={notice.key} text={notice.text} failed={notice.failed || notice.stays} sending={notice.sending} onUndo={notice.change === undefined ? undefined : undo} onDone={dismiss} />}
  </CardRow>;
}

/** Who may look and act across the bot's work. The server says whether this person may change it. */
function OperatorsRow() {
  const { bot, write, saving } = useCard(), [list, setList] = useState<BotOperatorsView | "failed" | null>(null), [asked, setAsked] = useState<{ one: OperatorView; sending: boolean } | null>(null);
  const path = `/api/bots/${encodeURIComponent(bot.id)}/operators`, label = t("botAccess.operators");
  const read = useCallback(() => api<BotOperatorsView>(path), [path]);
  const load = useCallback(() => { setList(null); void read().then(setList, () => setList("failed")); }, [read]);
  useEffect(load, [load]);
  if (list === null) return <CardRow id="operators" label={label} value={t("common.loading")} />;
  if (list === "failed") return <CardRow id="operators" label={label}><LoadFailed onRetry={load} className="mt-1" /></CardRow>;
  const keysOf = ({ operators }: BotOperatorsView) => operators.map(({ key }) => key);
  const keep = async (change: (now: OperatorKey[]) => OperatorKey[]) => write<OperatorKey[]>({
    field: `${bot.id}:operators`, to: change(keysOf(await read().catch(() => list))),
    read: async () => { const now = await read(); setList(now); return keysOf(now); },
    write: async (next) => { const now = await api<BotOperatorsView>(path, { method: "PUT", body: JSON.stringify({ operators: next }) }); setList(now); return keysOf(now); },
  }, { at: "operators", said: t("common.saved") });
  const apply = async () => {
    setAsked({ ...asked!, sending: true });
    await keep((now) => [...now.filter((key) => key !== asked!.one.key), asked!.one.key]);
    setAsked(null);
  };
  return <CardRow id="operators" label={label}>
    <div className="mt-1"><OperatorsList view={list} busy={asked?.sending === true || saving("operators")} onAdd={(one) => setAsked({ one, sending: false })}
      onRemove={(one) => { setAsked(null); void keep((now) => now.filter((key) => key !== one.key)); }} /></div>
    {asked && <InlinePreview key={asked.one.key} title={t("botAccess.operators.add")} sending={asked.sending} onApply={() => void apply()} onCancel={() => setAsked(null)}
      preview={told(t("studio.card.operators.to", { name: asked.one.name, bot: bot.name }))} />}
  </CardRow>;
}
