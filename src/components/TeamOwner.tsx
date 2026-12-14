// A team bot's owner on a Team Cloud: the picker that changes it (for an Admin, or its owner now), a teammate's face,
// and this person's Needs you.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Bell, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { avatarMarks } from "@/lib/avatar-marks";
import { t } from "@/lib/i18n";
import { isTypeaheadKey, typeaheadMatch, typeaheadText, type Typeahead } from "@/lib/menu-keys";
import { api, openThread, type Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useShowThreads } from "@/lib/thread-preferences";
import { askingWhom, ownerChanged, ownerOf, personId, sameId, pictureOf, refreshNeedsYou, useTeamPeople, type TeamPeople, type TeamPerson } from "@/state/team-people";
import type { NeedsYouItem } from "../../shared/today";
import { useInboxSupport } from "@/state/inbox";
import { navigateThreadMenu } from "./BotProjects";
import { useHeldMenuMotion } from "./MenuMotion";
import { useMenuPress } from "./menu-press";
import { MENU_HEADING, MENU_SHEET } from "./menu-recipe";

export type OwnerPickerTarget = { botId: string; current: string | null; x: number; y: number };

const hosts: Array<(target: OwnerPickerTarget) => void> = [];
/** Opens the picker of the host mounted last, from a bot's menu. */
export function requestOwnerPick(target: OwnerPickerTarget): void {
  hosts.at(-1)?.(target);
}

export function OwnerPickerHost() {
  const [target, setTarget] = useState<OwnerPickerTarget | null>(null);
  useEffect(() => {
    hosts.push(setTarget);
    return () => { hosts.splice(hosts.lastIndexOf(setTarget), 1); };
  }, []);
  const close = useCallback(() => setTarget(null), []);
  return <OwnerPicker target={target} onClose={close} />;
}

const initial = (person: TeamPerson) => person.name.trim().charAt(0).toUpperCase() || "?";
const HUES = ["bg-[#5B8DEF]", "bg-[#E0745B]", "bg-[#4FAF7F]", "bg-[#B26BD9]", "bg-[#D9A23B]", "bg-[#3BA7B8]"];
const hueOf = (email: string) => HUES[[...email].reduce((sum, char) => sum + char.charCodeAt(0), 0) % HUES.length];

/** A teammate's picture, or their initial when they have none or it fails to load. */
export function PersonFace({ person, size = 18 }: { person: TeamPerson; size?: number }) {
  const team = useTeamPeople();
  const picture = pictureOf(person, team);
  const [failed, setFailed] = useState<string | null>(null);
  if (picture && failed !== picture) {
    return <img {...avatarMarks("person", "picture")} src={picture} alt="" aria-hidden="true" draggable={false} data-person-picture={person.email} onError={() => setFailed(picture)}
      style={{ width: size, height: size }} className="inline-block shrink-0 rounded-full bg-raised object-cover" />;
  }
  return <span {...avatarMarks("person", "initials")} aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
    className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none", team?.perPerson ? "bg-control text-ink" : cn("text-white", hueOf(person.email)))}>{initial(person)}</span>;
}

/** Changes a bot's owner. */
export function OwnerPicker({ target, onClose }: { target: OwnerPickerTarget | null; onClose: () => void }) {
  const dispatch = useStoreDispatch();
  const team = useTeamPeople();
  const motion = useHeldMenuMotion(target);
  const shown = motion.value;
  const [busy, setBusy] = useState(false);
  const typed = useRef<Typeahead | null>(null);
  useEffect(() => {
    if (!target) return;
    const onDown = (event: MouseEvent) => { if (!(event.target instanceof Element) || !event.target.closest("[data-owner-picker]")) onClose(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [target, onClose]);
  const menuRef = useRef<HTMLDivElement>(null);
  const opened = Boolean(target && team?.perPerson);
  // The keyboard starts on the owner of now and goes back to what opened the picker. The bot's menu gives its focus back
  // in the same commit, and effects clean up before they run, so that is who opened it here.
  useEffect(() => {
    if (!opened) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const options = menuRef.current;
    (options?.querySelector<HTMLElement>("[aria-checked=true]") ?? options?.querySelector<HTMLElement>("[role=menuitemradio]"))?.focus();
    return () => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); };
  }, [opened]);
  // Its height depends on how many people there are and how the line under them wraps.
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => { if (menuRef.current) setHeight(menuRef.current.offsetHeight); }, [shown, team?.people.length]);
  if (!motion.shown || !shown || !team) return null;
  const pick = async (person: TeamPerson) => {
    if (busy) return;
    setBusy(true);
    try {
      const answer = await api<{ bot?: Bot }>(`/api/bots/${shown.botId}/reports-to`, { method: "PUT", body: JSON.stringify(team.perPerson ? { person: person.key } : { email: person.email }) });
      if (answer?.bot) dispatch({ type: "botPatched", bot: answer.bot });
      ownerChanged();
      onClose();
    } catch (error) {
      dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      event.stopPropagation();
      navigateThreadMenu(event);
      return;
    }
    if (!isTypeaheadKey(event) || busy) return;
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]"));
    const current = options.findIndex((option) => option === document.activeElement);
    typed.current = typeaheadText(typed.current, event.key, Date.now());
    const next = typeaheadMatch(team.people.map((person) => person.name), current, typed.current.text);
    if (next !== null) {
      event.preventDefault();
      event.stopPropagation();
      options[next]?.focus();
    }
  };
  const top = Math.max(8, Math.min(shown.y, window.innerHeight - height - 8));
  const left = Math.max(8, Math.min(shown.x, window.innerWidth - 260));
  return createPortal(
    <div ref={menuRef} data-owner-picker role="menu" aria-label={t("lookedAfter.owner")} style={{ top, left }} onKeyDown={team.perPerson ? onKeyDown : undefined}
      className={cn("fixed z-50 w-[248px] overflow-hidden", MENU_SHEET, motion.className)} {...motion.exitProps}>
      <div className={MENU_HEADING}>{t("lookedAfter.owner")}</div>
      <div className="flex max-h-[260px] flex-col gap-1 overflow-y-auto">
        {team.people.map((person) => (
          <button key={person.email} type="button" role="menuitemradio" aria-checked={sameId(personId(person), shown.current ?? "")} aria-disabled={busy || undefined}
            onClick={() => void pick(person)}
            className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[14px] leading-[18px] text-ink", team.perPerson && "focus-visible:inset-ring-2 focus-visible:inset-ring-focus", sameId(personId(person), shown.current ?? "") ? "bg-menu-active" : "hover:bg-menu-hover")}>
            <PersonFace person={person} size={20} />
            <span className="min-w-0 flex-1">
              <span title={team.perPerson ? person.name : undefined} className="block truncate">{person.you ? t("owner.you", { name: person.name }) : person.name}</span>
              <span className="block truncate text-[11px] text-ink-secondary">{person.email}</span>
            </span>
            {sameId(personId(person), shown.current ?? "") && <Check size={14} className="shrink-0 text-accent" />}
          </button>
        ))}
      </div>
      <div className="px-2 pb-1 text-[12px] leading-4 text-ink-tertiary">{t("lookedAfter.pickHint")}</div>
    </div>,
    document.body,
  );
}

/** The bot menu's line: "Owner: Bob…". */
export function ownerMenuLabel(bot: Bot, team: TeamPeople): string {
  const owner = ownerOf(bot, team);
  return owner ? t("lookedAfter.menu", { name: owner.name }) : t("lookedAfter.menuNone");
}

export function pickOwnerOf(bot: Bot, team: TeamPeople, at: { x: number; y: number }): void {
  const owner = ownerOf(bot, team);
  requestOwnerPick({ botId: bot.id, current: owner ? personId(owner) : null, x: at.x, y: at.y });
}

/** A tag or passed message is done once its person opens it, even in a shared chat someone else already read. */
function readConversation(groups: ReadonlyArray<{ id: string; threadId: string; tasks?: ReadonlyArray<{ threadId: string }> }>, botId: string, threadId: string) {
  const group = groups.find((one) => one.threadId === threadId || one.tasks?.some((task) => task.threadId === threadId));
  void (group ? api(`/api/groups/${group.id}/read`, { method: "POST", body: JSON.stringify({ threadId }) }) : api(`/api/bots/${botId}/read`, { method: "POST", body: JSON.stringify({ threadId }) }))
    .then(() => refreshNeedsYou()).catch(() => {});
}

/** A Needs you line's title, after the face of the teammate it is from. */
export function NeedsYouTitle({ item, title }: { item: NeedsYouItem; title: string }) {
  const from = item.kind === "message" && item.fromEmail ? { email: item.fromEmail, name: item.from, role: "member" } : null;
  if (!from) return <span className="w-full truncate text-[13px] text-ink">{title}</span>;
  return <span className="flex w-full min-w-0 items-center gap-1.5 text-[13px] text-ink"><PersonFace person={from} size={16} /><span className="min-w-0 truncate">{title}</span></span>;
}

/** One thing that needs this person, opening its conversation. */
export function NeedsYouLine({ item, onOpened }: { item: NeedsYouItem; onOpened?: () => void }) {
  const botId = "botId" in item ? item.botId : item.botIds[0]!;
  const botName = useStoreSelector((s) => s.bots.find((bot) => bot.id === botId)?.name) ?? t("needsYou.aBot");
  const store = useStoreRef();
  const dispatch = useStoreDispatch();
  const showThreads = useShowThreads();
  const title = item.kind === "message" ? t("needsYou.message", { name: item.from })
    : item.kind === "question" ? t("needsYou.asking", { bot: botName }) : t("needsYou.fix", { bot: botName });
  const text = "text" in item ? item.text : "";
  return <button type="button" role="menuitem"
    onClick={() => {
      onOpened?.();
      if (!item.threadId) return;
      const latest = store.state();
      openThread(dispatch, { botId, threadId: item.threadId }, latest, showThreads);
      if (item.kind === "message") readConversation(latest.groups, botId, item.threadId);
    }}
    className="flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left hover:bg-menu-hover">
    <NeedsYouTitle item={item} title={title} />
    {text && <span className="w-full truncate text-[12px] text-ink-secondary">{text}</span>}
  </button>;
}

/** For a server older than this page, where the person has no inbox: what the bots ask of them, newest first. */
export function NeedsYouButton({ compact = false }: { compact?: boolean }) {
  const team = useTeamPeople();
  const support = useInboxSupport();
  const [open, setOpen] = useState(false);
  const press = useMenuPress(() => setOpen((value) => !value));
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => { if (!(event.target instanceof Element) || !event.target.closest("[data-needs-you]")) setOpen(false); };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);
  const items = team?.needsYou ?? [];
  if (support !== "no" || !team || items.length === 0) return null;
  const label = t("needsYou.count", { count: items.length });
  return (
    <div data-needs-you className={cn("relative", compact ? "px-1" : "px-2 pb-1")}>
      <button type="button" aria-expanded={open} aria-haspopup="menu" aria-label={label} title={label} {...press.triggerProps}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium text-warning hover:bg-raised/60">
        <Bell size={15} aria-hidden="true" className="shrink-0" />
        {!compact && <span className="min-w-0 flex-1 truncate">{t("needsYou.title")}</span>}
        <span className="rounded-full bg-warning px-1.5 text-[11px] font-semibold tabular-nums text-panel">{items.length}</span>
      </button>
      {open && (
        <div role="menu" aria-label={t("needsYou.title")} className={cn("absolute left-2 right-2 top-full z-40 mt-1 max-h-[340px] overflow-y-auto", MENU_SHEET)}>
          {items.map((item) => <NeedsYouLine key={`${item.kind}:${item.id}`} item={item} onOpened={() => setOpen(false)} />)}
        </div>
      )}
    </div>
  );
}

/** Above an open question or approval in a shared team chat: whose answer it waits for. */
export function AskingLine({ botId, threadId }: { botId: string; threadId: string }) {
  const team = useTeamPeople();
  const bot = useStoreSelector((s) => s.bots.find((candidate) => candidate.id === botId));
  if (!team || !bot) return null;
  const person = askingWhom(bot, bot.tasks?.find((task) => task.threadId === threadId), team);
  if (!person) return null;
  return <div data-asking={person.email} className="mb-1.5 flex items-center gap-1.5 text-[12px] text-ink-secondary">
    <PersonFace person={person} size={14} />{person.you ? t("owner.askingYou") : t("owner.asking", { name: person.name })}
  </div>;
}
