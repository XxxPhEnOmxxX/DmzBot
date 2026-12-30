// The one page that makes or changes a trigger of a channel (2026-12-27-99, P17). The server decides what may be; what is
// dimmed here says why before asking.
import { useEffect, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { api, ApiError } from "@/state/api";
import { MESSENGER_KIND, type MessengerLinkView, type MessengerTriggerView, type MessengerView } from "../../../../shared/messengers";
import type { TriggerKind } from "../../../../shared/messenger-triggers";
import { parseNodeId, type StudioPreview, type StudioView } from "../../../../shared/studio";
import { matches } from "../../../../shared/trigger-words";
import { NodeModal } from "../open/NodeModal";
import { PreviewBody } from "../PreviewBody";
import { gapText } from "./channel-words";

const KINDS = ["word", "newcomer", "down"] as const;
const FIELD = "mt-1 block w-full rounded-lg border border-hairline bg-inset px-3 py-2 text-[14px] text-ink";
const QUIET = "text-[12px] leading-4 text-ink-secondary", ROW = "flex min-h-8 items-center gap-2 touch:min-h-10";
/** The refusals that are about the groups chosen. */
const OF_GROUPS = new Set(["group", "follows", "groups"]);

const listed = (words: string) => words.split(",").map((word) => word.trim()).filter(Boolean);
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
const inRange = (value: string, max: number) => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= max;

/** The groups under this channel, each with whether the bot reads all that is said there, and why not. */
function groupsOf(view: StudioView, channel: string, bot: string) {
  const under = new Set(view.places.filter(({ parent }) => parent === `channel:${channel}`).map(({ node }) => node));
  return view.nodes.filter((node) => node.kind === "channel-group" && under.has(node.id)).map((node) => {
    const mode = view.items.find((item) => item.holder === node.id && item.family === "group-mode")?.name;
    const there = view.links.some((one) => one.from === node.id && one.to === `bot:${bot}`);
    const why = node.state !== "active" ? "stopped" as const : !there ? "notThere" as const : mode === "follows" || mode === "acts" ? null : "called" as const;
    return { id: parseNodeId(node.id)!.id, name: node.name, why };
  });
}

export interface TriggerFormProps {
  channel: MessengerView;
  link: MessengerLinkView;
  view: StudioView;
  /** The one being changed; absent for a new one. */
  editing?: MessengerTriggerView;
  onClose: () => void;
  onDone: () => void;
}

export function TriggerForm({ channel, link, view, editing, onClose, onDone }: TriggerFormProps) {
  const bot = "bot" in link.to ? link.to.bot : "";
  const takesGroups = link.permissions.includes("groups") && !channel.gaps.groups;
  const [kind, setKind] = useState<TriggerKind>(editing?.kind ?? (takesGroups ? "word" : "down"));
  const [name, setName] = useState(editing?.name ?? ""), [chosen, setChosen] = useState<string[]>(editing?.groups.map(({ id }) => id) ?? []);
  const [words, setWords] = useState(editing?.words?.join(", ") ?? ""), [phrase, setPhrase] = useState("");
  const [perPerson, setPerPerson] = useState(String(editing?.perPerson ?? 3)), [perGroup, setPerGroup] = useState(String(editing?.perGroup ?? 20));
  const [instructions, setInstructions] = useState(editing?.instructions ?? "");
  const [tells, setTells] = useState<boolean | null>(null), [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<{ code?: unknown; message: string } | null>(null);
  const [ask, setAsk] = useState<{ operation: object; preview: StudioPreview } | null>(null);

  useEffect(() => {
    let left = false;
    api<{ kinds: { kind: string; can: { tellsNewcomers: boolean } }[] }>("/api/messengers/kinds")
      .then(({ kinds }) => { if (!left) setTells(Boolean(kinds.find((one) => one.kind === channel.kind)?.can.tellsNewcomers)); }, () => {});
    return () => { left = true; };
  }, [channel.kind]);

  const heard = kind !== "down", list = listed(words), groups = groupsOf(view, channel.id, bot);
  const wordsRight = list.length >= 1 && list.length <= 20 && list.every((word) => word.length >= 2 && word.length <= 60);
  const ready = name.trim() && instructions.trim()
    && (!heard || (takesGroups && chosen.length > 0 && inRange(perPerson, 20) && inRange(perGroup, 100))) && (kind !== "word" || wordsRight);

  const operation = (): object | null => {
    const brakes = { groups: chosen, perPerson: Number(perPerson), perGroup: Number(perGroup) };
    const full = { name: name.trim(), instructions: instructions.trim(), ...(heard ? brakes : {}), ...(kind === "word" ? { words: list } : {}) };
    if (!editing) return { op: "add_trigger", link: link.id, trigger: { kind, ...full } };
    const had: Record<string, unknown> = { ...editing, groups: editing.groups.map(({ id }) => id) };
    const patch = Object.fromEntries(Object.entries(full).filter(([key, value]) => !same(had[key], value)));
    return Object.keys(patch).length ? { op: "change_trigger", trigger: editing.id, revision: editing.revision, patch } : null;
  };

  const send = async (op: object | null, mark?: string) => {
    if (!op) { onClose(); return; }
    setSending(true);
    setRefused(null);
    try {
      await api("/api/studio/apply", { method: "POST", body: JSON.stringify({ operations: [op], ...(mark !== undefined && { mark }) }) });
      onDone();
    } catch (cause) {
      const body = cause instanceof ApiError ? cause.body : undefined;
      if (body?.preview) setAsk({ operation: op, preview: body.preview as StudioPreview });
      else setRefused({ code: body?.code, message: cause instanceof ApiError ? cause.message : t("identity.error.unreachable") });
      setSending(false);
    }
  };

  const at = (where: "groups" | "kind" | "form") => {
    if (!refused) return null;
    const of = OF_GROUPS.has(String(refused.code)) ? "groups" : refused.code === "expiry" ? "kind" : "form";
    return of === where ? <p role="alert" className="mt-1 text-danger">{refused.message}</p> : null;
  };
  const text = (label: string, value: string, change: (value: string) => void, error = "", type = "text") => <label className="mt-3 block text-[13px] text-ink-secondary">{label}
    <input aria-label={label} type={type} value={value} aria-invalid={error ? true : undefined} onChange={(event) => change(event.target.value)} className={FIELD} />
    {error && <span role="alert" className="mt-1 block text-danger">{error}</span>}
  </label>;
  const cannot = (one: TriggerKind): ReactNode => {
    if (one === "down") return null;
    if (!takesGroups) return channel.gaps.groups ? gapText(channel.gaps.groups) : t("studio.channels.trigger.noPermission");
    return one === "newcomer" && tells === false ? t("studio.channels.trigger.noNewcomers") : null;
  };
  const kindDisabled = (one: TriggerKind) => one !== "down" && (!takesGroups || (one === "newcomer" && !tells));

  const body = <>
    <fieldset disabled={Boolean(editing)} data-trigger-field="kind">
      <legend className="font-medium">{t("studio.channels.trigger.when")}</legend>
      {KINDS.map((one) => <label key={one} className={`${ROW} ${kindDisabled(one) ? "text-ink-tertiary" : ""}`}>
        <input type="radio" name="trigger-kind" aria-label={t(`studio.channels.trigger.kind.${one}`)} checked={kind === one} disabled={kindDisabled(one)} onChange={() => { setKind(one); setRefused(null); }} />
        <span>{t(`studio.channels.trigger.kind.${one}`)}{cannot(one) && <span className="block text-[12px] leading-4">{cannot(one)}</span>}</span>
      </label>)}
      {at("kind")}
    </fieldset>
    {text(t("studio.channels.trigger.name"), name, (value) => setName(value.slice(0, 60)))}
    {heard && <fieldset className="mt-3" data-trigger-field="groups">
      <legend className="font-medium">{t("studio.channels.trigger.where")}</legend>
      {groups.map((group) => {
        const kept = chosen.includes(group.id), off = group.why !== null && !kept;
        return <label key={group.id} className={`${ROW} ${off ? "text-ink-tertiary" : ""}`}>
          <input type="checkbox" aria-label={group.name} disabled={off} checked={kept} onChange={(event) => { setRefused(null); setChosen(event.target.checked ? [...chosen, group.id] : chosen.filter((id) => id !== group.id)); }} />
          <span><bdi>{group.name}</bdi>{group.why && ` — ${t(`studio.channels.trigger.group.${group.why}`)}`}</span>
        </label>;
      })}
      {!groups.length && <p className={QUIET}>{t("studio.channels.trigger.noGroupsYet")}</p>}
      {at("groups")}
    </fieldset>}
    {kind === "newcomer" && channel.kind === MESSENGER_KIND.telegram && <p className={`mt-2 ${QUIET}`}>{t("studio.channels.trigger.telegramAdmin")}</p>}
    {kind === "word" && <>
      {text(t("studio.channels.trigger.words"), words, setWords, words && !wordsRight ? t("studio.channels.trigger.wordsRule") : "")}
      <p className={`mt-1 ${QUIET}`}>{t("studio.channels.trigger.wordsHint")}</p>
      {text(t("studio.channels.trigger.try"), phrase, setPhrase)}
      <p role="status" className="mt-1 text-[12px] leading-4">{phrase && list.length ? t(matches(list, phrase) ? "studio.channels.trigger.wouldFire" : "studio.channels.trigger.wouldNot") : ""}</p>
    </>}
    {heard && <fieldset className="mt-3">
      <legend className="font-medium">{t("studio.channels.trigger.brake")}</legend>
      <div className="grid grid-cols-2 gap-3">
        {text(t("studio.channels.trigger.perPerson"), perPerson, setPerPerson, inRange(perPerson, 20) ? "" : t("studio.channels.trigger.range", { max: 20 }), "number")}
        {text(t("studio.channels.trigger.perGroup"), perGroup, setPerGroup, inRange(perGroup, 100) ? "" : t("studio.channels.trigger.range", { max: 100 }), "number")}
      </div>
    </fieldset>}
    <label className="mt-3 block text-[13px] text-ink-secondary">{t("studio.channels.trigger.instructions")}
      <textarea aria-label={t("studio.channels.trigger.instructions")} rows={3} maxLength={4000} value={instructions} onChange={(event) => setInstructions(event.target.value)} className={FIELD} />
    </label>
    <p className="mt-3 text-[13px] text-ink-secondary">{t("studio.channels.trigger.aloneLater")}</p>
    {at("form")}
  </>;

  const title = editing ? t("studio.channels.trigger.editTitle", { name: editing.name }) : t("studio.channels.trigger.add");
  const first = { title, body, foot: <button type="button" className="ui-button ui-button-primary" disabled={!ready || sending} onClick={() => void send(operation())}>{editing ? t("common.save") : t("studio.channels.trigger.saveOff")}</button> };
  const second = ask && { title, body: <PreviewBody preview={ask.preview} />, foot: <button type="button" className="ui-button ui-button-primary" disabled={sending} onClick={() => void send(ask.operation, ask.preview.mark)}>{t("studio.move.apply")}</button> };
  return <NodeModal onClose={onClose} onBack={() => setAsk(null)} steps={second ? [first, second] : [first]} />;
}
