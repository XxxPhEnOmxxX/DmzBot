// Facts bots added to About me on their own; a removed fact is remembered by identity and never added again.
// In server mode each person has a list of their own, under their folder; `person` names it. Without one it is the
// server's single list. What was forgotten is the one of the audience the forget came from (the person, the room, or the
// bot's own folder), and server mode neither reads nor writes the single list's.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

import { writeFileAtomic } from "./atomic.ts";
import { audienceMember, audienceRoom, layerAudience } from "./audience.ts";
import { DATA_DIR } from "./config.ts";
import { forgottenHash, mentionsForgotten, type ForgottenHash } from "./forgotten-hashes.ts";
import { readServerMode } from "./identity/server-mode.ts";
import { factIdentity, foldForMatch, passageMatcher } from "./memory-entries.ts";
import { redactSecretsInText } from "./redact.ts";

const MAX_KEPT = 200;
const MAX_REMOVED = 500;
const MAX_FORGOTTEN = 200;
const TEXT_MAX = 300;

export interface LearnedFact {
  id: string;
  text: string;
  line: string;
  botId: string;
  botName: string;
  at: number;
}

interface LearnedFile {
  learned: LearnedFact[];
  removed: string[];
  /** What the person asked a bot to forget, as they named it: no bot learns a fact that mentions one again. */
  forgotten?: string[];
  /** The same in server mode, without the words. */
  forgottenHashes?: ForgottenHash[];
}

const PERSON = /^p_[\w-]{22}$/;

function filePath(person?: string): string {
  if (person === undefined) return join(DATA_DIR, "profile-learned.json");
  if (!PERSON.test(person)) throw new Error("not a person key");
  return join(DATA_DIR, "people", person, "learned.json");
}

/** Where the list of a memory layer's audience is kept; null for the server's single list (local mode). */
function forgottenFile(layer: string): string | null {
  const audience = layerAudience(layer);
  const member = audienceMember(audience);
  if (member !== null && PERSON.test(member)) return filePath(member);
  const room = audienceRoom(audience);
  if (member === null && room === null && !readServerMode(process.env)) return null;
  const name = member !== null ? `member-${member}` : room !== null ? `room-${room}` : `bot-${layer}`;
  return join(DATA_DIR, "forgotten", `${name.replace(/[^\w-]/g, "_")}.json`);
}

function load(person?: string): LearnedFile {
  return read(filePath(person));
}

function read(path: string): LearnedFile {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<LearnedFile>;
    const learned = Array.isArray(parsed.learned)
      ? parsed.learned.filter((f): f is LearnedFact =>
        Boolean(f) && typeof f.id === "string" && typeof f.text === "string" && typeof f.line === "string" && typeof f.botId === "string" && typeof f.botName === "string" && typeof f.at === "number")
      : [];
    const removed = Array.isArray(parsed.removed) ? parsed.removed.filter((r): r is string => typeof r === "string") : [];
    const forgotten = Array.isArray(parsed.forgotten) ? parsed.forgotten.filter((r): r is string => typeof r === "string") : [];
    const forgottenHashes = Array.isArray(parsed.forgottenHashes)
      ? parsed.forgottenHashes.filter((f): f is ForgottenHash => Boolean(f) && typeof f.h === "string" && typeof f.n === "number")
      : [];
    return { learned, removed, forgotten, forgottenHashes };
  } catch {
    return { learned: [], removed: [], forgotten: [] };
  }
}

function save(file: LearnedFile, person?: string): void {
  write(file, filePath(person));
}

function write(file: LearnedFile, path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileAtomic(path, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
}

export function listLearnedFacts(person?: string): LearnedFact[] {
  return [...load(person).learned].reverse();
}

export function aboutMeLine(fact: { text: string; botName: string }, today: string): string {
  return `- ${today} · learned by ${fact.botName.replace(/·/g, "-").replace(/\s+/g, " ").trim().slice(0, 60)} · ${fact.text}`;
}

/** A line aboutMeLine wrote: learned from chats, not typed by the person. */
export const LEARNED_LINE = /^\s*-\s*\d{4}-\d{2}-\d{2} · learned by [^·\n]* · /;

function lineIdentity(line: string): string {
  return factIdentity(line.replace(LEARNED_LINE, ""));
}

export function planLearned(from: { botId: string; botName: string }, texts: readonly string[], aboutMe: string, today: string, now = Date.now(), person?: string): LearnedFact[] {
  const file = load(person);
  const known = new Set([...file.removed, ...aboutMe.split("\n").map(lineIdentity)]);
  const forgotten = forgottenIn(file);
  const out: LearnedFact[] = [];
  for (const raw of texts) {
    const text = redactSecretsInText(raw.replace(/\s+/g, " ").trim()).slice(0, TEXT_MAX);
    const key = factIdentity(text);
    if (!key || known.has(key) || forgotten(text)) continue;
    known.add(key);
    out.push({ id: randomUUID(), text, line: aboutMeLine({ text, botName: from.botName }, today), botId: from.botId, botName: from.botName, at: now });
  }
  return out;
}

export function commitLearned(facts: readonly LearnedFact[], person?: string): void {
  if (!facts.length) return;
  const file = load(person);
  file.learned = [...file.learned, ...facts].slice(-MAX_KEPT);
  save(file, person);
}

/** Facts a person asked to have forgotten leave their list too. */
export function dropLearned(mentions: (text: string) => boolean, person: string): void {
  const file = load(person);
  const kept = file.learned.filter((fact) => !mentions(fact.text));
  if (kept.length !== file.learned.length) save({ ...file, learned: kept }, person);
}

export function appendAboutMe(aboutMe: string, lines: readonly string[], maxChars = 24_000): string | null {
  if (!lines.length) return aboutMe;
  const base = aboutMe.replace(/\s+$/, "");
  const next = base ? `${base}\n${lines.join("\n")}` : lines.join("\n");
  return next.length > maxChars ? null : next;
}

function forgottenIn(file: LearnedFile): (text: string) => boolean {
  const matchers = (file.forgotten ?? []).map(passageMatcher).filter((match): match is (text: string) => boolean => match !== null);
  return (text) => matchers.some((matches) => matches(text)) || mentionsForgotten(file.forgottenHashes ?? [], text);
}

/** `layer` is the memory folder the text is for or comes from; without one, the single list. */
export function isForgotten(text: string, layer?: string): boolean {
  const own = layer === undefined ? null : forgottenFile(layer);
  return forgottenIn(own ? read(own) : load())(text);
}

/** Learned facts that mention it are dropped and never added again, and so is any fact that mentions it later. In server
 * mode only for the audience of `layer`, whose own learned facts the caller drops with About me (about-me.ts). */
export function rememberForgotten(passage: string, mentions: (text: string) => boolean, layer?: string): void {
  const own = layer === undefined ? null : forgottenFile(layer);
  if (own) {
    const file = read(own);
    const added = forgottenHash(passage);
    file.forgottenHashes = [...(file.forgottenHashes ?? []).filter((kept) => kept.h !== added.h), added].slice(-MAX_FORGOTTEN);
    return write(file, own);
  }
  const file = load();
  const gone = file.learned.filter((fact) => mentions(fact.text));
  const folded = foldForMatch(passage);
  file.learned = file.learned.filter((fact) => !mentions(fact.text));
  file.removed = [...file.removed, ...gone.map((fact) => factIdentity(fact.text))].slice(-MAX_REMOVED);
  file.forgotten = [...(file.forgotten ?? []).filter((kept) => kept !== folded), folded].slice(-MAX_FORGOTTEN);
  save(file);
}

/** The person asked to remember something again: what they forgot before stops blocking it. */
export function clearForgotten(text: string, layer?: string): void {
  const own = layer === undefined ? null : forgottenFile(layer);
  if (own) {
    const file = read(own);
    const hashes = (file.forgottenHashes ?? []).filter((hash) => !mentionsForgotten([hash], text));
    if (hashes.length !== (file.forgottenHashes ?? []).length) write({ ...file, forgottenHashes: hashes }, own);
    return;
  }
  const file = load();
  const kept = (file.forgotten ?? []).filter((passage) => !passageMatcher(passage)?.(text));
  if (kept.length === (file.forgotten ?? []).length) return;
  save({ ...file, forgotten: kept, removed: file.removed.filter((identity) => identity !== factIdentity(text)) });
}

/** A forget from this layer is kept for its audience: server mode. */
export function forgetsPerAudience(layer: string): boolean {
  return forgottenFile(layer) !== null;
}

/** Save About me before committing removal, so a failed profile save leaves the fact retryable. */
export function removeLearned(id: string, aboutMe: string, saveAboutMe?: (text: string) => void, person?: string): { fact: LearnedFact; aboutMe: string } | null {
  const file = load(person);
  const fact = file.learned.find((f) => f.id === id);
  if (!fact) return null;
  const lines = aboutMe.split("\n");
  const at = lines.indexOf(fact.line);
  if (at !== -1) lines.splice(at, 1);
  const next = lines.join("\n");
  if (next !== aboutMe) saveAboutMe?.(next);
  file.learned = file.learned.filter((f) => f.id !== id);
  file.removed = [...file.removed, factIdentity(fact.text)].slice(-MAX_REMOVED);
  save(file, person);
  return { fact, aboutMe: next };
}

/** What this server learned about the person, and what the person removed, as another server takes them. */
export function learnedState(): { learned: LearnedFact[]; removed: string[] } {
  const { learned, removed } = load();
  return { learned, removed };
}

/** Another server's learned facts and removals: each fact neither removed here nor already in About me is added to it
 * once, and its removals are remembered here too. Null when About me has no room for them. */
export function adoptLearned(facts: readonly LearnedFact[], removed: readonly string[], aboutMe: string): { aboutMe: string; added: number } | null {
  const file = load();
  const tombstones = new Set([...file.removed, ...removed]);
  const known = new Set([...file.learned.map((fact) => factIdentity(fact.text)), ...aboutMe.split("\n").map(lineIdentity)]);
  const held = new Set([...file.learned.map((fact) => fact.id), ...file.learned.map((fact) => factIdentity(fact.text))]);
  const lines: string[] = [], kept: LearnedFact[] = [];
  for (const fact of facts) {
    const key = factIdentity(fact.text);
    if (!key || tombstones.has(key)) continue;
    if (!held.has(fact.id) && !held.has(key)) { kept.push(fact); held.add(fact.id).add(key); }
    if (!known.has(key)) { lines.push(fact.line); known.add(key); }
  }
  const next = appendAboutMe(aboutMe, lines);
  if (next === null) return null;
  const removals = [...new Set([...file.removed, ...removed])].slice(-MAX_REMOVED);
  const removalsChanged = removals.length !== file.removed.length || removals.some((identity, i) => identity !== file.removed[i]);
  if (kept.length || removalsChanged) save({ ...file, learned: [...file.learned, ...kept].slice(-MAX_KEPT), removed: removals });
  return { aboutMe: next, added: lines.length };
}
