// What the server removes of conversations that no longer exist: at the delete, their idle engines, package installs and
// tool results (conversation-folder-cleanup.ts); on a timer, the tool results and engine sessions a delete left behind
// (tool-results-sweep.ts, engine-session-sweep.ts). Of the conversations that do exist, only the engine sessions they
// moved off go, once a week untouched; their tool results stay.
//
// A conversation exists while the records name it or messages.db holds a message of it. When the transcripts cannot be
// read, or neither knows any conversation, the sweeps remove nothing: records that did not load would make every
// conversation look deleted.
import { join } from "node:path";

import { closeIdleEngines } from "../drivers/session-idle.ts";
import { type ConversationFolderCleanup, createConversationFolderCleanup, deleteTimeCleanup, gateResultsName, hookResultsName, linuxProcessPaths, liveThreadIds, type LiveRecords } from "./conversation-folder-cleanup.ts";
import type { DeleteLeftoversDeps, EngineSessionFolders } from "./delete-leftovers.ts";
import { startEngineSessionSweep, type SessionHolder } from "./engine-session-sweep.ts";
import { startToolResultsSweep } from "./tool-results-sweep.ts";
import { threadsMentioning, transcriptThreads } from "./transcript-mentions.ts";

export interface ConversationCleanupDeps {
  dataDir: string;
  env: NodeJS.ProcessEnv;
  store: LiveRecords & { readonly bots: ReadonlyArray<SessionHolder> };
  /** The settings and routines as text, which may name a folder; null while they are not loaded. */
  settings(): string | null;
  engineFolders(): EngineSessionFolders;
  /** Any turn running anywhere on this server. */
  turnsRunning(): boolean;
  log?(line: string): void;
}

/** Starts the sweeps, and returns what a delete calls. */
export function createConversationCleanup(deps: ConversationCleanupDeps): Pick<DeleteLeftoversDeps, "closeEngines" | "folders"> & Pick<ConversationFolderCleanup, "takeWhole"> {
  const { dataDir, env, store, engineFolders, turnsRunning, log } = deps;
  const transcripts = join(dataDir, "messages.db");

  /** Every conversation that exists now. */
  const existing = async (): Promise<Set<string>> => {
    const ids = new Set([...await transcriptThreads(transcripts), ...liveThreadIds(store)]);
    if (!ids.size) throw new Error("no conversation is known, so the records may not have loaded");
    return ids;
  };
  /** Tool results: every existing conversation's stay, one made since the pass began included. */
  const keepsResults = async (): Promise<(name: string) => boolean> => {
    const kept = new Set([...await existing()].flatMap((id) => [hookResultsName(id), gateResultsName(id)]));
    return (name) => kept.has(name) || liveThreadIds(store).has(name);
  };
  /** Engine sessions: the records say which one a conversation is on, and the sweep never takes that one. A conversation
   * only messages.db knows has no such record, so all of its sessions stay. */
  const keepsSessions = async (): Promise<(threadId: string) => boolean> => {
    const ids = await existing(), recorded = liveThreadIds(store);
    return (threadId) => ids.has(threadId) && !recorded.has(threadId);
  };

  startToolResultsSweep({ keeps: keepsResults, env, dataDir, root: join(dataDir, "tool-results"), turnsRunning, log });
  startEngineSessionSweep({ keeps: keepsSessions, env, dataDir, bots: () => store.bots, folders: engineFolders, turnsRunning, log });
  const folders = createConversationFolderCleanup({
    dataDir, records: () => store, heldText: deps.settings, log,
    mentions: (words) => threadsMentioning(transcripts, words), processFolders: linuxProcessPaths, processPaths: linuxProcessPaths,
  });
  return {
    closeEngines: closeIdleEngines,
    folders: deleteTimeCleanup(env, () => folders),
    takeWhole: folders.takeWhole,
  };
}
