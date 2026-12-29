// A bot's skills as its settings read and change them, and bringing one in.
import type { SkillCurationShown } from "../../../shared/skill-curation";
import { t } from "@/lib/i18n";
import { skillImportLines } from "@/lib/skill-import";
import type { SkillImportSummary } from "../../../shared/skill-import";
import { useEffect, useRef, useState } from "react";
import type { Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";

export interface ManagedSkill {
  name: string;
  description: string;
  enabled: boolean;
  source: string;
  warnings: string[];
  /** "imported": one copy brought in from this computer for every bot, switched per bot and removable from one bot.
   * "native": loaded by the bot's engine from a skills folder of its own; changed only there.
   * "project": shipped in the folder the bot works in; used while the owner trusts project skills, changed only there. */
  origin?: "private" | "library" | "all-bots" | "imported" | "native" | "project";
  /** Why a library skill is on this bot: assigned to it, given to every bot, or given to its group. */
  via?: "assigned" | "everyBot" | "group";
  /** On all of the person's bots, a bot made later too; the switch is this bot's own. */
  allBots?: boolean;
  /** One the bot learned and stopped using: idle, or archived. */
  curation?: SkillCurationShown;
  canUseOnAllBots?: boolean;
  /** An imported skill that is on but not in this bot's list: the bot finds it when a task needs it. */
  listed?: boolean;
  /** An imported copy whose source folder is gone: removing it clears DmzBot's copy for every bot. */
  sourceGone?: boolean;
}

/** On all of the person's bots, with this bot's own switch. */
export const onAllBots = (skill: ManagedSkill): boolean => skill.allBots === true;
export const fromGroup = (skill: ManagedSkill): boolean => skill.via === "group";

/** One of this bot's own skills, on, that this person may put on all of their bots (the server says so per skill). */
export const canUseOnAllBots = (skill: ManagedSkill): boolean => skill.canUseOnAllBots === true;

/** A skill that lives in a folder of the person's, read only here. */
export const inFolder = (skill: ManagedSkill): boolean => skill.origin === "native" || skill.origin === "project";

/** A skill's switch: on whenever the skill is on, including an imported one the bot finds only when a task needs it,
 * so one click always turns it fully off. */
export const skillSwitchOn = (skill: ManagedSkill): boolean => skill.enabled;

/** Taking a skill off: what is asked first, and the route. `everywhere`: a copy brought in from this computer, off every bot. */
export function skillRemoval(botId: string, skill: ManagedSkill, everywhere = false): { ask: string; path: string } {
  const { name } = skill, path = `/api/bots/${botId}/skills/${encodeURIComponent(name)}`;
  if (skill.origin === "imported") return everywhere
    ? { ask: t(skill.sourceGone ? "skills.imported.removeStaleConfirm" : "studio.skills.removeEverywhereAsk", { name }), path: `${path}?scope=all-bots` }
    : { ask: t("skills.imported.removeConfirm", { name }), path };
  if (skill.origin === "library") return { ask: t("skills.unassignConfirm", { name }), path };
  return skill.allBots ? { ask: t("skills.allBots.removeConfirm", { name }), path: `${path}/all-bots` } : { ask: t("skills.removeLearnedConfirm", { name }), path };
}

export interface LibraryPoolSkill {
  name: string;
  description: string;
}

interface StagedSkillSummary {
  id: string;
  name: string;
  gist: string;
}

export function useManagedSkills(bot: Bot) {
  const { request: api } = useBotEditor();
  const [skills, setSkills] = useState<ManagedSkill[]>([]);
  const [assignedSkills, setAssignedSkills] = useState<string[]>([]);
  const [libraryPool, setLibraryPool] = useState<LibraryPoolSkill[]>([]);
  const [addFromLibrary, setAddFromLibrary] = useState("");
  const [staged, setStaged] = useState<StagedSkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState<{ skill: ManagedSkill; text: string } | null>(null);
  const assignmentBusy = useRef(false);
  /** What the last "use on all bots" left to say: bots that keep a different copy of their own. */
  const [note, setNote] = useState("");

  const refresh = async (cancelled?: () => boolean) => {
    try {
      const result = (await api(`/api/bots/${bot.id}/skills`)) as {
        skills?: ManagedSkill[];
        staged?: StagedSkillSummary[];
        library?: LibraryPoolSkill[];
        assignedSkills?: string[];
      };
      if (cancelled?.()) return;
      setSkills(result.skills ?? []);
      setStaged(result.staged ?? []);
      setLibraryPool(result.library ?? []);
      setAssignedSkills(result.assignedSkills ?? []);
      setAddFromLibrary("");
      setError("");
    } catch (cause) {
      if (!cancelled?.()) setError(cause instanceof Error ? cause.message : t("skills.error.loadLearned"));
    } finally {
      if (!cancelled?.()) setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setReviewing(null);
    void refresh(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [bot.id]);

  const putAssignments = async (name: string, remove = false) => {
    const listing = (await api(`/api/bots/${bot.id}/skills`)) as { assignedSkills?: string[] };
    const current = listing.assignedSkills ?? assignedSkills;
    const next = remove ? current.filter((skill) => skill !== name) : [...new Set([...current, name])];
    await api(`/api/bots/${bot.id}/skills-library`, {
      method: "PUT",
      body: JSON.stringify({ skills: next }),
    });
    await refresh();
  };

  const addToBot = async () => {
    const name = addFromLibrary.trim();
    if (!name || assignmentBusy.current) return;
    assignmentBusy.current = true;
    setWorking(name);
    setError("");
    try {
      await putAssignments(name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.assign"));
    } finally {
      assignmentBusy.current = false;
      setWorking("");
    }
  };

  const toggle = async (skill: ManagedSkill) => {
    setWorking(skill.name);
    setError("");
    try {
      // Native skills live in the engine's own folders, and one on all the person's bots is switched here for this bot
      // only: the switch only affects this bot.
      if (skill.origin === "native" || skill.allBots) {
        await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, {
          method: "PATCH",
          body: JSON.stringify({ enabled: !skill.enabled }),
        });
        await refresh();
        return;
      }
      // A group passes the skill to all its bots: switching it off here opts this bot out, not the whole library.
      if (fromGroup(skill) && skill.enabled) {
        await api(`/api/bots/${bot.id}/skills-library/${encodeURIComponent(skill.name)}`, { method: "DELETE" });
        await refresh();
        return;
      }
      if (skill.origin === "library" && skill.enabled) {
        await api(`/api/skills-library/${encodeURIComponent(skill.name)}`, {
          method: "PATCH",
          body: JSON.stringify({ enabled: !skill.enabled }),
        });
        await refresh();
        return;
      }
      if (!skill.enabled) {
        // Security: a disabled import has not necessarily been reviewed; its integrity-checked bytes need one explicit
        // review before they reach the prompt.
        const result = (await api(skill.origin === "library" ? `/api/skills-library/${encodeURIComponent(skill.name)}` : `/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`)) as { text?: string };
        if (!result.text) throw new Error(t("skills.error.contentsRelearn"));
        setReviewing({ skill, text: result.text });
        return;
      }
      await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: false }),
      });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.update"));
    } finally {
      setWorking("");
    }
  };

  const enableReviewed = async () => {
    if (!reviewing) return;
    const { skill } = reviewing;
    setWorking(skill.name);
    setError("");
    try {
      await api(skill.origin === "library" ? `/api/skills-library/${encodeURIComponent(skill.name)}` : `/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: true }),
      });
      setReviewing(null);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.enable"));
    } finally {
      setWorking("");
    }
  };

  /** Puts one of this bot's own skills on all of the person's bots; a bot with a different copy of its own keeps it. */
  const putOnAllBots = async (skill: ManagedSkill) => {
    setWorking(skill.name);
    setError("");
    setNote("");
    try {
      const result = (await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}/all-bots`, { method: "POST" })) as { kept?: string[]; off?: string[] };
      const said = [
        ...(result.kept?.length ? [t("skills.allBots.kept", { names: result.kept.join(", ") })] : []),
        ...(result.off?.length ? [t("skills.allBots.flaggedOff", { names: result.off.join(", ") })] : []),
      ];
      if (said.length) setNote(said.join(" "));
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.allBots.failed"));
    } finally {
      setWorking("");
    }
  };

  return {
    skills, staged, loading, working, setWorking, error, setError, note, reviewing, setReviewing, refresh, toggle, enableReviewed, putOnAllBots,
    libraryPool, addFromLibrary, setAddFromLibrary, assignmentBusy, putAssignments, addToBot,
  };
}

export function useSkillImport(botId: string, { refresh, setError }: Pick<ReturnType<typeof useManagedSkills>, "refresh" | "setError">, failure: string) {
  const { request: api } = useBotEditor();
  const [source, setSource] = useState("");
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<string[] | null>(null);

  const selection = useRef(botId);
  useEffect(() => {
    selection.current = botId;
    setImporting(false);
    setImported(null);
    setSource("");
    return () => { selection.current = ""; };
  }, [botId]);
  const submit = async () => {
    const trimmed = source.trim();
    if (importing || !trimmed) return;
    setImporting(true);
    try {
      setError("");
      setImported(null);
      const result = await api<{ imported?: SkillImportSummary[] }>(`/api/bots/${botId}/skills`, {
        method: "POST",
        body: JSON.stringify({ source: trimmed }),
      });
      if (selection.current !== botId) return;
      setImported(skillImportLines(result.imported ?? []));
      setSource("");
      await refresh(() => selection.current !== botId);
    } catch (cause) {
      if (selection.current === botId) setError(cause instanceof Error && cause.message ? cause.message : failure);
    } finally {
      if (selection.current === botId) setImporting(false);
    }
  };

  return { source, setSource, importing, imported, submit };
}
