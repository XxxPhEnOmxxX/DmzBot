// What a link releases of the granting person's memory with that bot (Q861): MEMORY.md and the topic notes of that one
// layer, put in the prompt, so the model names no file.
// Security invariants: a bot with a shell can write its own memory folder, so no link is followed, in a file or in a
// folder above it; no logs, conversation notes or other layer are read.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { withoutExpired } from "../memory-entries.ts";
import { TOPIC_INDEX_MAX_TOPICS } from "../memory-topics.ts";
import { isMemoryTopicName, loadMemory, MEMORY_MAX_BYTES, MEMORY_MAX_LINES, memoryDate, workspaceDir } from "../workspace.ts";

const found = (path: string) => { try { return lstatSync(path); } catch { return null; } };

/** The topic notes as blocks, newest first and the archive last, within what MEMORY.md itself may hold. */
function topics(dir: string): string {
  if (!found(dir)?.isDirectory()) return "";
  const notes = readdirSync(dir).filter(isMemoryTopicName)
    .flatMap((name) => { const info = found(join(dir, name)); return info?.isFile() ? [{ name, size: info.size, at: info.mtimeMs }] : []; })
    .sort((a, b) => Number(a.name === "archive.md") - Number(b.name === "archive.md") || b.at - a.at || a.name.localeCompare(b.name));
  const today = memoryDate();
  const read: string[] = [], left: string[] = [];
  let room = MEMORY_MAX_BYTES;
  for (const { name, size } of notes) {
    // A file many times the whole budget is not even opened.
    const lines = size <= 4 * MEMORY_MAX_BYTES ? withoutExpired(readFileSync(join(dir, name), "utf8"), today).text.trim().split("\n") : null;
    if (lines?.length === 1 && !lines[0]) continue;
    const cut = lines && lines.length > MEMORY_MAX_LINES ? "\n(the rest of this file was not read)" : "";
    const block = lines && `memory/${name}:\n${lines.slice(0, MEMORY_MAX_LINES).join("\n")}${cut}`;
    if (block && Buffer.byteLength(block) <= room) {
      read.push(block);
      room -= Buffer.byteLength(block);
    } else left.push(`memory/${name}`);
  }
  if (left.length > TOPIC_INDEX_MAX_TOPICS) left.splice(TOPIC_INDEX_MAX_TOPICS, Infinity, `${left.length - TOPIC_INDEX_MAX_TOPICS} more`);
  if (left.length) read.push(`Too long to include, so not read: ${left.join(", ")}.`);
  return read.join("\n\n");
}

export function linkMemory(layer: string): string | null {
  const root = workspaceDir(layer);
  if (!found(root)?.isDirectory()) return null;
  const index = found(join(root, "MEMORY.md"))?.isFile() ? loadMemory(layer)?.text : undefined;
  return [index, topics(join(root, "memory"))].filter(Boolean).join("\n\n") || null;
}
