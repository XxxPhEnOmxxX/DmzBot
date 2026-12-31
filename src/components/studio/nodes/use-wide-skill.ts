import { useCallback, useEffect, useRef, useState } from "react";
import type { SkillsLibrarySkillUsageWire } from "../../../../shared/skill-usage";
import type { StudioPreview } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { api, ApiError } from "@/state/api";

/** A library skill as it reaches the bots. */
interface Reach { everyBot: boolean; groups: string[]; /** Who has it, by id. */ bots: string[]; text: string; /** Which version of its files. */ stamp: string }
interface Asked { skill: string; title: string; preview: StudioPreview | null; error?: string; sending: boolean; reach?: Reach; run: (reach?: Reach) => Promise<Said | Reach> }
interface Said { text: string; failed?: boolean; undo?: () => Promise<Said> }
export interface WideNotice extends Said { key: number; skill: string; sending?: boolean }

const words = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));
const libraryPath = (name: string): string => `/api/skills-library/${encodeURIComponent(name)}`;

async function reachOf(name: string): Promise<Reach> {
  const [{ skills }, { text, stamp }] = await Promise.all([api<{ skills: SkillsLibrarySkillUsageWire[] }>("/api/skills-library"), api<{ text: string; stamp: string }>(libraryPath(name))]);
  const row = skills.find((one) => one.name === name);
  if (!row) throw new Error(t("studio.skills.gone"));
  return { everyBot: row.everyBot, groups: row.groups ?? [], bots: row.assignedBots.map(({ id }) => id), text, stamp };
}
const setLibrary = (name: string, body: object) => api(libraryPath(name), { method: "PATCH", body: JSON.stringify(body) });
/** Turns it on as it was seen, or not at all: false when it reaches more bots now, or its files are others. */
async function turnOnAsSeen(name: string, { stamp, everyBot, groups, bots }: Reach): Promise<boolean> {
  try {
    await setLibrary(name, { enabled: true, seen: { stamp, everyBot, groups, bots } });
    return true;
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 409 && cause.body?.errorKey === "serverError.skill.changedSince") return false;
    throw cause;
  }
}

const shows = (lines: string[], shown: string[], undoable: boolean): StudioPreview => ({ mark: "", confirm: true, lines, shown, gains: [], losses: [], hidden: false, undoable });
const reachShown = ({ bots, everyBot, text }: Reach): StudioPreview =>
  shows([bots.length === 1 ? t("studio.skills.gets.one") : t("studio.skills.gets.other", { count: bots.length }), ...(everyBot ? [t("studio.skills.later")] : [])], [text], true);

/** What reaches more bots than the one open: a library skill on or off for all, and one of the bot's own put on every bot of
 * its person. Taking away holds at once, with an undo; giving is shown first. `changed`: something was written. */
export function useWideSkill({ hold, changed }: { hold: () => () => void; changed: () => void }) {
  const [asking, setAsking] = useState<Asked | null>(null), [notice, setNotice] = useState<WideNotice | null>(null);
  const keys = useRef(0), busy = useRef(false), current = useRef<Asked | null>(null), done = useRef(changed);
  current.current = asking; done.current = changed;
  const waits = asking !== null;
  useEffect(() => (waits ? hold() : undefined), [waits, hold]);

  const say = useCallback((skill: string, said: Said) => setNotice({ key: ++keys.current, skill, ...said }), []);
  /** One write at a time, so that a second press is not a second change. */
  const once = useCallback(async (skill: string, work: () => Promise<Said | null>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const said = await work();
      if (said) { say(skill, said); done.current(); }
    } catch (cause) { say(skill, { text: words(cause), failed: true }); } finally { busy.current = false; }
  }, [say]);

  const turnOff = useCallback((skill: string) => { setAsking(null); void once(skill, async () => {
    const before = await reachOf(skill);
    await setLibrary(skill, { enabled: false });
    return { text: t("studio.skills.offEverywhere", { name: skill }), undo: async () => {
      return await turnOnAsSeen(skill, before) ? { text: t("studio.undone") } : { text: t("studio.field.since"), failed: true };
    } };
  }); }, [once]);

  const askOn = useCallback((skill: string) => {
    const asked: Asked = { skill, title: t("studio.skills.onAsk", { name: skill }), preview: null, sending: false, run: async (shown) => {
      if (!shown || !await turnOnAsSeen(skill, shown)) return await reachOf(skill);
      return { text: t("studio.skills.onEverywhere", { name: skill }), undo: async () => { await setLibrary(skill, { enabled: false }); return { text: t("studio.undone") }; } };
    } };
    setNotice(null);
    setAsking(asked);
    const still = (next: Partial<Asked>) => setAsking((now) => (now?.run === asked.run ? { ...now, ...next } : now));
    void reachOf(skill).then((reach) => still({ reach, preview: reachShown(reach) }), (cause) => {
      if (current.current?.run !== asked.run) return;
      setAsking(null);
      say(skill, { text: words(cause), failed: true });
    });
  }, [say]);

  /** Brings an archived skill back to the bot. */
  const restore = useCallback((bot: string, skill: string) => { setAsking(null); void once(skill, async () => {
    const { skill: now } = await api<{ skill?: { enabled: boolean } }>(`/api/bots/${encodeURIComponent(bot)}/skills/${encodeURIComponent(skill)}/restore`, { method: "POST" });
    // Restoring does not switch it on.
    return { text: t(now?.enabled === false ? "studio.skills.restoredOff" : "studio.skills.restored", { name: skill }) };
  }); }, [once]);

  /** `others`: how many more bots of the person's there are. */
  const askYours = useCallback((bot: string, skill: string, others: number) => {
    setNotice(null);
    setAsking({ skill, title: t("studio.skills.yoursAsk", { name: skill }), sending: false,
      preview: shows([others === 1 ? t("studio.skills.yours.one") : t("studio.skills.yours.other", { count: others }), t("studio.skills.later"), t("studio.skills.yoursKept")], [], false),
      run: async () => {
        const { kept = [], off = [], failed = [] } = await api<{ kept?: string[]; off?: string[]; failed?: string[] }>(`/api/bots/${encodeURIComponent(bot)}/skills/${encodeURIComponent(skill)}/all-bots`, { method: "POST" });
        const left = [
          ...(kept.length ? [t("skills.allBots.kept", { names: kept.join(", ") })] : []),
          ...(off.length ? [t("skills.allBots.flaggedOff", { names: off.join(", ") })] : []),
          ...(failed.length ? [t("studio.skills.yoursFailed", { names: failed.join(", ") })] : []),
        ];
        return { text: [t("studio.skills.yoursDone", { name: skill }), ...left].map((line) => (line.endsWith(".") ? line : `${line}.`)).join(" "), failed: left.length > 0 };
      } });
  }, []);

  const apply = useCallback(() => {
    const asked = current.current;
    if (!asked?.preview || asked.sending) return;
    const still = (next: Partial<Asked> | null) => setAsking((now) => (now?.run === asked.run ? next && { ...now, ...next } : now));
    still({ sending: true, error: undefined });
    void asked.run(asked.reach).then((answer) => {
      if ("bots" in answer) return still({ sending: false, reach: answer, preview: reachShown(answer), error: t("studio.skills.again") });
      still(null);
      say(asked.skill, answer);
      done.current();
    }, (cause) => still({ sending: false, error: words(cause) }));
  }, [say]);
  const cancel = useCallback(() => setAsking((now) => (now?.sending ? now : null)), []);

  const undo = useCallback((said: WideNotice) => {
    if (!said.undo || said.sending) return;
    setNotice({ ...said, sending: true });
    void once(said.skill, said.undo).then(() => setNotice((now) => (now?.key === said.key ? { ...now, sending: false } : now)));
  }, [once]);
  const dismiss = useCallback(() => setNotice(null), []);
  /** Takes a skill off, once said yes to. */
  const remove = useCallback((skill: string, path: string) => { setAsking(null); void once(skill, async () => {
    await api(path, { method: "DELETE" });
    setNotice(null);
    done.current();
    return null;
  }); }, [once]);
  return { asking, notice, turnOff, askOn, askYours, restore, apply, cancel, undo, dismiss, remove };
}
