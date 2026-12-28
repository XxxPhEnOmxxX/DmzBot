// Server mode (2026-12-13-04): who uses this bot, for whoever holds bots.manage. Everyone has a level and each person
// theirs (no access, view, chat, edit), saved at once; a person's row shows the higher of the two, since that is what
// they get. The owner and who manages bots are named as that, since a level neither gives nor takes theirs. A
// conversation is never part of what is shown here.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Loader2, Search } from "lucide-react";

import { t } from "@/lib/i18n";
import { useIdentity } from "@/identity/use-identity";
import { type Bot } from "@/state/store";
import { personId, retryTeamPeople, sameId, useTeamPeople, useTeamPeopleStatus, type TeamPerson } from "@/state/team-people";
import { botOwner } from "../../../shared/bot-owner";
import { atLeast, BOT_ACCESS_LEVELS, higherLevel, type BotAccess, type BotAccessLevel, type GrantedLevel } from "../../../shared/bot-access";
import { accessOfBot, ownLevel, saveAccess, withPerson } from "../bot-access/access";
import { Select } from "../Select";
import { PersonFace } from "../TeamOwner";

/** Whether the bot's settings offer this screen: in server mode, to whoever manages bots. */
export function useShowsPersonAccess(): boolean {
  const identity = useIdentity();
  return identity.status === "server" && identity.me.permissions.includes("bots.manage");
}

export const LEVEL_KEYS = { none: "botSettings.personAccess.level.none", view: "botSettings.personAccess.level.view", chat: "botSettings.personAccess.level.chat", edit: "botSettings.personAccess.level.edit" } as const;

type Saving = "idle" | "saving" | "saved";

const LEVEL_BOX = "flex w-40 shrink-0 rounded-lg outline outline-1 outline-ink-secondary focus-within:outline-focus max-sm:min-h-11 max-sm:w-full";

function LoadingPeople() {
  const [showSpinner, setShowSpinner] = useState(false);
  useEffect(() => {
    const timeout = setTimeout(() => setShowSpinner(true), 300);
    return () => clearTimeout(timeout);
  }, []);
  return (
    <div role="status" data-person-access-loading className="min-h-128 rounded-xl border border-hairline/40 bg-card p-4 text-[13px] text-ink-secondary max-sm:min-h-176">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className="size-3.5">{showSpinner && <Loader2 size={14} className="animate-spin" />}</span>
        {t("botSettings.personAccess.loading")}
      </span>
    </div>
  );
}

/** One level chosen: whose, and what they had. */
export interface AccessChoice { /** `everyone`, or the person's key. */ at: string; name: string; from: BotAccessLevel; to: BotAccessLevel }
/** Who takes the changes in place of saving them here, and what it shows under each. */
export interface AccessTaker { /** `change` goes over the access as the server has it when it is saved. */ take(change: (access: BotAccess) => BotAccess, choice: AccessChoice): void; busy: boolean; below(at: string): ReactNode }

export function PersonAccessSection({ bot, taker }: { bot: Bot; taker?: AccessTaker }) {
  const team = useTeamPeople(), peopleStatus = useTeamPeopleStatus();
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<Saving>("idle");
  const [error, setError] = useState<string | null>(null);
  const access = accessOfBot(bot);
  const hintId = useId();
  const retried = useRef(false), retryRef = useRef<HTMLButtonElement>(null), searchRef = useRef<HTMLInputElement>(null);
  // Try again leaves the screen while the people load: the keyboard goes to what comes after it, unless it went elsewhere.
  useEffect(() => {
    const next = peopleStatus === "loading" ? null : retryRef.current ?? searchRef.current;
    if (!retried.current || !next) return;
    retried.current = false;
    if (document.activeElement === document.body) next.focus();
  }, [peopleStatus, team]);

  if (peopleStatus === "failed") {
    return (
      <div className="flex flex-col items-start gap-2 rounded-xl border border-hairline/40 bg-card p-4" data-person-access-failed>
        <p role="alert" className="text-[13px] text-danger">{t("botSettings.personAccess.failed")}</p>
        <button ref={retryRef} type="button" onClick={() => { retried.current = true; retryTeamPeople(); }} className="rounded-md px-2 py-1 text-[13px] text-accent-text hover:bg-ink/[0.06] max-sm:min-h-11">{t("botSettings.personAccess.retry")}</button>
      </div>
    );
  }
  if (!team || peopleStatus === "loading") return <LoadingPeople />;

  const owner = botOwner(bot);
  const yours = Boolean(owner && team.me && sameId(personId(team.me), owner));
  const people = [...team.people].sort((a, b) => a.name.localeCompare(b.name));
  const roleOf = (person: TeamPerson) => owner && sameId(personId(person), owner) ? t("botSettings.personAccess.owner") : person.managesBots ? t("botSettings.personAccess.manager") : null;
  const wanted = query.trim().toLowerCase();
  const shown = people.filter((person) => !wanted || person.name.toLowerCase().includes(wanted) || person.email.toLowerCase().includes(wanted))
    .map((person) => ({ person, role: roleOf(person) }));
  const nobody = access.everyone === "none" && Object.keys(access.people).length === 0;

  const held = taker ? taker.busy : saving === "saving";
  const save = async (change: (access: BotAccess) => BotAccess, choice: AccessChoice) => {
    if (taker) { if (!held) taker.take(change, choice); return; }
    setSaving("saving");
    setError(null);
    try {
      await saveAccess(bot.id, change(access));
      setSaving("saved");
    } catch (cause) {
      setSaving("idle");
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const change = (key: string, name: string, from: BotAccessLevel, level: BotAccessLevel) => {
    const entry = (now: BotAccess) => Object.keys(now.people).find((existing) => sameId(existing, key)) ?? key;
    return save((now) => withPerson(now, entry(now), level === "none" ? null : (level as GrantedLevel)), { at: key, name, from, to: level });
  };
  const changeEveryone = (level: BotAccessLevel) => save((now) => ({ everyone: level, people: now.people }), { at: "everyone", name: t("botSettings.personAccess.everyone"), from: access.everyone, to: level });
  // A level below what everyone gets would do nothing for one person, so it is not offered.
  const options = (floor: BotAccessLevel) => BOT_ACCESS_LEVELS.map((level) => <option key={level} value={level} disabled={!atLeast(level, floor)}>{t(LEVEL_KEYS[level])}</option>);

  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-hairline/40 bg-card p-4" data-person-access>
      <p className="text-[13px] leading-relaxed text-ink-secondary">{t("botSettings.personAccess.subtitle")}</p>
      {bot.unitShared && <p className="text-[13px] text-ink">{t("botSettings.personAccess.alsoGroup")}</p>}
      {nobody && !bot.unitShared && <p className="text-[13px] text-ink" data-person-access-empty>{t(yours ? "botSettings.personAccess.onlyYou" : "botSettings.personAccess.onlyOwner")}</p>}
      <div data-person-access-everyone className="flex min-w-0 items-center gap-3 max-sm:flex-col max-sm:items-stretch max-sm:gap-2">
        <span className="min-w-0 flex-1"><span className="block text-[14px] text-ink">{t("botSettings.personAccess.everyone")}</span><span id={`${hintId}-everyone`} className="block text-[12px] text-ink-secondary">{t("botSettings.personAccess.everyoneHint")}</span></span>
        <div className={LEVEL_BOX}>
          <Select variant="field" size="md" className="w-full" aria-label={t("botSettings.personAccess.everyone")} aria-describedby={`${hintId}-everyone`} value={access.everyone} aria-disabled={held}
            onChange={(event) => void changeEveryone(event.target.value as BotAccessLevel)}>
            {options("none")}
          </Select>
        </div>
      </div>
      {taker?.below("everyone")}
      <label className="flex items-center gap-2 rounded-lg border border-ink-secondary px-2 py-1.5 text-[13px] text-ink-secondary focus-within:border-focus max-sm:py-0">
          <Search size={14} aria-hidden="true" />
          <input ref={searchRef} data-person-access-search type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            aria-label={t("botSettings.personAccess.search")} placeholder={t("botSettings.personAccess.search")} className="min-w-0 flex-1 bg-transparent text-ink outline-none max-sm:min-h-11" />
        </label>
      <ul className="flex flex-col divide-y divide-hairline/30">
        {shown.map(({ person, role }, index) => {
          const own = ownLevel(access, personId(person), person.email);
          const inherited = access.everyone !== "none" && atLeast(access.everyone, own);
          const fromId = `${hintId}-from-${index}`;
          return (
            <li key={person.key ?? person.email} data-person-access-row={person.name} className="flex min-w-0 flex-wrap items-center gap-x-3 py-2 max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:gap-y-2">
              <PersonFace person={person} size={28} />
              <span className="min-w-0 flex-1"><span title={person.name} className="block truncate text-[14px] text-ink">{person.name}</span><span className="block truncate text-[12px] text-ink-secondary">{person.email}</span>
                {!role && inherited && <span id={fromId} className="block text-[12px] text-ink-secondary">{t("botSettings.personAccess.fromEveryone")}</span>}</span>
              {role ? <span data-person-access-role className="w-40 shrink-0 px-3 text-[13px] text-ink-secondary max-sm:col-start-2 max-sm:w-full max-sm:px-0">{role}</span> : <div className={`${LEVEL_BOX} max-sm:col-span-2`}>
                <Select variant="field" size="md" className="w-full" aria-label={person.name} aria-describedby={inherited ? fromId : undefined} value={higherLevel(access.everyone, own)} aria-disabled={held}
                  onChange={(event) => void change(personId(person), person.name, higherLevel(access.everyone, own), event.target.value as BotAccessLevel)}>
                  {options(access.everyone)}
                </Select>
              </div>}
              {taker && <div className="min-w-0 basis-full max-sm:col-span-2">{taker.below(personId(person))}</div>}
            </li>
          );
        })}
      </ul>
      {!taker && <p role="status" aria-live="polite" data-person-access-status className="min-h-[18px] text-[12px] text-ink-secondary">
        {saving === "saving" ? t("botSettings.personAccess.saving") : saving === "saved" ? t("botSettings.personAccess.saved") : ""}
      </p>}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </div>
  );
}
