import { useCallback, useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { fetchMemoryDoc, fetchMemoryOverview, fetchThreadNotes, MEMORY_INDEX, saveMemoryDoc, saveThreadNotes, type MemoryDoc, type MemoryFileInfo, type MemoryOverview, type TextSaveResult, type ThreadNotesDoc } from "@/lib/memory";
import { draftField } from "../open/studio-config";

/** One text of a bot's memory. `path` names it in the node; the notes of a conversation have no path of the bot's. */
export interface MemoryFile { path: string; name: string; kind: "index" | "topic" | "log" | "thread"; thread?: string; info?: MemoryFileInfo }

const TOPICS = "memory/";
export const indexFile: MemoryFile = { path: MEMORY_INDEX, name: MEMORY_INDEX, kind: "index" };
export const topicFile = (name: string, info?: MemoryFileInfo): MemoryFile => ({ path: `${TOPICS}${name}`, name, kind: "topic", info });
export const logFile = (info: MemoryFileInfo): MemoryFile => ({ path: info.path, name: info.name, kind: "log", info });
const THREADS = "thread:";
/** `title` for the notes of a conversation that is not the one beside. */
export const threadFile = (thread: string, title?: string): MemoryFile => ({ path: `${THREADS}${thread}`, name: title === undefined ? t("studio.memory.thread") : t("studio.memory.threadOf", { title }), kind: "thread", thread });

/** What was typed in a file and not saved; and what the person had written before taking the version saved meanwhile. */
export const typedField = ({ path }: Pick<MemoryFile, "path">): string => draftField("memory", path);
const KEPT = draftField("memory", "kept:");
export const keptField = ({ path }: Pick<MemoryFile, "path">): string => `${KEPT}${path}`;
/** The topics with a draft, by name: one of them may not be a file yet, or any more. */
export const draftedTopics = (fields: readonly string[]): string[] => drafted(fields, TOPICS);
/** The conversations whose notes have a draft, by id: it is found again whatever is open beside. */
export const draftedThreads = (fields: readonly string[]): string[] => drafted(fields, THREADS);
function drafted(fields: readonly string[], of: string): string[] {
  const typed = draftField("memory", of), kept = `${KEPT}${of}`;
  return [...new Set(fields.flatMap((field) => (field.startsWith(typed) ? [field.slice(typed.length)] : field.startsWith(kept) ? [field.slice(kept.length)] : [])))];
}

export const saveMemoryFile = (bot: string, file: MemoryFile, text: string, seen: string): Promise<TextSaveResult<MemoryDoc>> =>
  file.thread === undefined ? saveMemoryDoc(bot, file.path, text, seen) : saveThreadNotes(bot, file.thread, text, seen);

/** Reads again whenever `stamp` is another; the last answer to the same `key` stays meanwhile. Null as the key reads nothing. */
function useRead<T>(key: string | null, stamp: string, read: () => Promise<T>) {
  const [state, setState] = useState<{ key: string | null; value: T | null; failed: boolean }>({ key, value: null, failed: false }), [tries, setTries] = useState(0);
  useEffect(() => {
    if (key === null) return;
    let left = false;
    read().then((value) => { if (!left) setState({ key, value, failed: false }); }, () => { if (!left) setState((now) => ({ key, value: now.key === key ? now.value : null, failed: true })); });
    return () => { left = true; };
    // `key` says all that `read` depends on.
  }, [key, stamp, tries]);
  const again = useCallback(() => setTries((now) => now + 1), []), put = useCallback((value: T) => setState({ key, value, failed: false }), [key]);
  const own = key !== null && state.key === key;
  return { value: own ? state.value : null, failed: own && state.failed, again, put };
}

export const useMemoryFiles = (bot: string, active: boolean, stamp: string) => useRead<MemoryOverview>(active ? bot : null, stamp, () => fetchMemoryOverview(bot));
export const useThreadNotes = (bot: string, thread: string, active: boolean, stamp: string) => useRead<ThreadNotesDoc>(active ? `${bot}:${thread}` : null, stamp, () => fetchThreadNotes(bot, thread));
export const useMemoryFile = (bot: string, file: MemoryFile, stamp: string) =>
  useRead<MemoryDoc>(`${bot}:${file.path}`, stamp, () => (file.thread === undefined ? fetchMemoryDoc(bot, file.path) : fetchThreadNotes(bot, file.thread)));
