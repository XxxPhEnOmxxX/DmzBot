// The bot's own learned skills a turn used, from everything the server is left with when it ends.
import { join } from "node:path";

import { LEARN_SOURCE_PREFIX } from "../skill-learn.ts";
import { NATIVE_SKILL_DIRS, readManifest, skillTarget, type SkillManifestEntry } from "../skills.ts";
import type { Message, Store } from "../store.ts";
import { TASK_WORKSPACES_DIR, workspaceDir } from "../workspace.ts";
import { skillsReadByText, skillsReadByTools, type SkillFolders, type ToolCall } from "./skill-reads.ts";
import { archivedSkills, noteSkillUse } from "./state.ts";

const learned = (entry: SkillManifestEntry): boolean =>
  !entry.allBots && Boolean(entry.appliedStageId) && entry.source.startsWith(LEARN_SOURCE_PREFIX);

/** Each learned skill the bot has on, or archived, with every folder that reaches it from a turn of this conversation. */
function learnedFolders(botId: string, threadId: string): SkillFolders {
  const root = workspaceDir(botId), task = join(TASK_WORKSPACES_DIR, botId, threadId), archived = archivedSkills(botId);
  return new Map(Object.entries(readManifest(botId)).filter(([name, entry]) => learned(entry) && (entry.enabled || Object.hasOwn(archived, name))).map(([name, entry]) => [name, [
    skillTarget(root, name, entry), join(root, "skills", name), `skills/${name}`,
    ...NATIVE_SKILL_DIRS.flatMap((dir) => [join(root, dir, name), join(task, dir, name), `${dir}/${name}`]),
  ]]));
}

/** Marks the ones of `names` that are learned skills of the bot. */
export function noteLearnedSkillUse(botId: string, names: Iterable<string>): void {
  const manifest = readManifest(botId);
  noteSkillUse(botId, [...names].filter((name) => Object.hasOwn(manifest, name) && learned(manifest[name]!)));
}

/** What the turn was asked: the words of others since the bot last spoke before it, and those that came while it ran. */
function askedOf(messages: readonly Message[], botOf: (message: Message) => string | undefined, botId: string, turnId: string): string {
  const own = (message: Message) => message.role === "bot" && botOf(message) === botId;
  const before = messages.findLastIndex((message) => own(message) && message.turnId !== undefined && message.turnId !== turnId);
  return messages.slice(before + 1).filter((message) => !own(message)).map((message) => message.text ?? "").join("\n");
}

export function noteTurnSkillUses(store: Pick<Store, "activePath" | "botByThread" | "groupByThread">, threadId: string, turnId: string, childCalls: readonly ToolCall[]): void {
  const threadBot = store.groupByThread(threadId) ? undefined : store.botByThread(threadId);
  const messages = store.activePath(threadId), botOf = (message: Message) => message.from?.botId ?? threadBot?.id;
  const bots = new Set([...(threadBot ? [threadBot.id] : []), ...messages.flatMap((message) => message.role === "bot" && message.turnId === turnId ? botOf(message) ?? [] : [])]);
  for (const botId of bots) {
    const skills = learnedFolders(botId, threadId);
    if (!skills.size) continue;
    const calls = messages.flatMap((message): ToolCall[] => {
      if (message.turnId !== turnId || botOf(message) !== botId) return [];
      if (message.kind === "subagent") return (message.subagent?.entries ?? []).flatMap((entry) => entry.kind === "tool" && entry.name ? [{ name: entry.name, input: entry.input }] : []);
      return message.kind === "activity" && message.tool?.name && !message.tool.setup ? [{ name: message.tool.name, input: message.tool.input }] : [];
    });
    noteSkillUse(botId, [...skillsReadByTools([...calls, ...childCalls], skills), ...skillsReadByText(askedOf(messages, botOf, botId, turnId), skills)]);
  }
}
