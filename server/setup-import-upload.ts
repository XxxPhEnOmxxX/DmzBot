// The import of a person's AI apps in server mode (2026-12-17-17): their files are not on this computer, so they upload a
// .zip and setup-import.ts reads it through its file operations, by the same closed list of paths.
// Security: the archive is untrusted. It is refused whole for a path that escapes, a link, anything but plain files and
// folders, or more entries or bytes than it may hold; only listed paths are ever inflated; nothing in it is written
// anywhere but a temporary copy removed by close(); and no secret in it is offered (names of env and header values only).
import { mkdtempSync, rmSync, writeFileSync, type Stats } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { holdsCredential, redactSecretsInText } from "../shared/redact.ts";
import type { SetupSource } from "../shared/setup-import.ts";
import { isRemoteMcpServer, type StoredMcpServer } from "./mcp-registry.ts";
import { findTools, uploadedSkills, type SetupHost, type SetupMachine } from "./setup-import.ts";
import { listZipSync, readZipMemberSync, safeArchivePath, type ZipMember } from "./zip-archive.ts";

export const UPLOAD_LIMITS = { zipBytes: 24 * 1024 * 1024, entries: 5_000, directoryBytes: 2 * 1024 * 1024, totalBytes: 64 * 1024 * 1024 };

export type UploadRefusal = "unreadable" | "unsafe" | "large";

export class UploadRefused extends Error {
  readonly reason: UploadRefusal;
  constructor(reason: UploadRefusal) {
    super(`the archive is ${reason}`);
    this.reason = reason;
  }
}

export interface UploadedTool {
  name: string;
  source: SetupSource;
  status: "new" | "present" | "conflict" | "policy" | "secret";
  /** As it would be saved: off, with every env and header value empty. */
  server: StoredMcpServer;
  /** The names of the values left out, for the person to fill in again. */
  values: string[];
}

export interface Upload {
  skills(): ReturnType<typeof uploadedSkills>;
  tools(current: Record<string, unknown>): UploadedTool[];
  /** Removes the temporary copy. */
  close(): void;
}

const HOME = resolve("/dmz-upload");
const TOOL_ROOTS = new Set([".claude", ".claude.json", ".codex", ".cursor", ".gemini", ".hermes", ".openclaw", ".config"]);
const FILE_TYPE = 0o170000;
const PLAIN_FILE = 0o100000;
const FOLDER = 0o040000;

/** What the Finder adds beside the person's files. */
const noise = (name: string) => name.startsWith("__MACOSX/") || name === ".DS_Store" || name.endsWith("/.DS_Store");

/** The files of the archive, each checked; anything unexpected refuses it all. */
function members(path: string): Array<{ parts: string[]; member: ZipMember }> {
  let listing;
  try {
    listing = listZipSync(path, { maxEntries: UPLOAD_LIMITS.entries, maxDirectoryBytes: UPLOAD_LIMITS.directoryBytes });
  } catch {
    throw new UploadRefused("unreadable");
  }
  if (listing.total > UPLOAD_LIMITS.entries) throw new UploadRefused("large");
  const files: Array<{ parts: string[]; member: ZipMember }> = [];
  const seen = new Set<string>();
  let bytes = 0;
  for (const { name, member } of listing.records) {
    const folder = name.endsWith("/");
    const plain = folder ? name.slice(0, -1) : name;
    const type = member ? (member.externalAttributes >>> 16) & FILE_TYPE : 0;
    if (!member || !safeArchivePath(plain) || seen.has(plain.toLowerCase()) || (type !== 0 && type !== (folder ? FOLDER : PLAIN_FILE))) {
      throw new UploadRefused("unsafe");
    }
    seen.add(plain.toLowerCase());
    bytes += member.uncompressedBytes;
    if (bytes > UPLOAD_LIMITS.totalBytes) throw new UploadRefused("large");
    if (!folder && !noise(name)) files.push({ parts: plain.split("/"), member });
  }
  return files;
}

/** Where each file sits in a home folder, whether the person zipped their home's tool folders, one tool folder's
 * contents (config.toml at its root means Codex's, else Claude Code's), or either inside one wrapper folder. */
function atHome(files: Array<{ parts: string[]; member: ZipMember }>): Array<{ parts: string[]; member: ZipMember }> {
  const first = files[0]?.parts[0];
  const wrapped = first !== undefined && !TOOL_ROOTS.has(first) && first !== "skills"
    && files.every((file) => file.parts.length > 1 && file.parts[0] === first);
  const inner = wrapped ? files.map((file) => ({ ...file, parts: file.parts.slice(1) })) : files;
  const tool = inner.some((file) => file.parts.length === 1 && file.parts[0] === "config.toml") ? ".codex" : ".claude";
  return inner.map((file) => {
    const [head] = file.parts;
    if (TOOL_ROOTS.has(head!)) return file;
    const under = head === "claude_desktop_config.json" ? [".config", "Claude"] : [tool];
    return { ...file, parts: [...under, ...file.parts] };
  });
}

function stats(member: ZipMember | null): Stats {
  const mode = member ? (member.externalAttributes >>> 16) & 0o777 : 0o700;
  return {
    isDirectory: () => member === null,
    isFile: () => member !== null,
    isSymbolicLink: () => false,
    nlink: 1,
    size: member?.uncompressedBytes ?? 0,
    mode,
  } as Stats;
}

function machineOf(path: string): SetupMachine {
  const files = new Map<string, ZipMember>();
  const folders = new Map<string, Set<string>>([[HOME, new Set()]]);
  for (const { parts, member } of atHome(members(path))) {
    let at = HOME;
    for (const [index, part] of parts.entries()) {
      folders.get(at)!.add(part);
      at = join(at, part);
      if (index < parts.length - 1) {
        if (files.has(at)) throw new UploadRefused("unsafe");
        if (!folders.has(at)) folders.set(at, new Set());
      }
    }
    files.set(at, member);
  }
  return {
    home: HOME,
    platform: "linux",
    env: {},
    fs: {
      lstat: (file) => (folders.has(file) ? stats(null) : files.has(file) ? stats(files.get(file)!) : null),
      readdir: (folder) => (folders.has(folder) ? [...folders.get(folder)!] : null),
      readlink: () => null,
      realpath: (folder) => folder,
      read: (file, max) => {
        const member = files.get(file);
        if (!member || member.uncompressedBytes > max) return null;
        try { return readZipMemberSync(path, member); } catch { return null; }
      },
    },
  };
}

const secretIn = (text: string) => holdsCredential(text) || redactSecretsInText(text) !== text;

const blank = (values: Record<string, string>) => Object.fromEntries(Object.keys(values)
  // Reserved for DmzBot: a custom server may set it to "1" only.
  .filter((name) => name !== "ELECTRON_RUN_AS_NODE").map((name) => [name, ""]));

/** The server without its values, or null when a secret sits where only the whole thing would work. */
function withoutSecrets(server: StoredMcpServer): { server: StoredMcpServer; values: string[] } | null {
  const off = { ...server, enabled: false };
  if (isRemoteMcpServer(off)) {
    if (secretIn(off.url)) return null;
    const { oauth: _oauth, ...rest } = off;
    const headers = blank(off.headers);
    return { server: { ...rest, headers }, values: Object.keys(headers) };
  }
  if (secretIn([off.command, ...off.args].join(" "))) return null;
  const env = blank(off.env);
  return { server: { ...off, env }, values: Object.keys(env) };
}

export function openUpload(zip: Buffer, host: Partial<Pick<SetupHost, "mcpPolicyRefusal">>): Upload {
  if (zip.length > UPLOAD_LIMITS.zipBytes) throw new UploadRefused("large");
  const folder = mkdtempSync(join(tmpdir(), "dmz-import-"));
  const close = () => rmSync(folder, { recursive: true, force: true });
  try {
    const path = join(folder, "upload.zip");
    writeFileSync(path, zip, { mode: 0o600 });
    const machine = machineOf(path);
    return {
      skills: () => uploadedSkills(machine),
      tools(current) {
        const found = findTools(machine, current, { mcpPolicyRefusal: host.mcpPolicyRefusal ?? (() => undefined) });
        const listed = [["new", found.fresh], ["present", found.present], ["conflict", found.conflicts], ["policy", found.refused]] as const;
        return listed.flatMap(([status, tools]) => tools.map(({ name, source, server }): UploadedTool => {
          const safe = withoutSecrets(server);
          return safe ? { name, source, status, ...safe }
            : { name, source, status: "secret", server: { command: "", args: [], env: {}, enabled: false }, values: [] };
        }));
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
