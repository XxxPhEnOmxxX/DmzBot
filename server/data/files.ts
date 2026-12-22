// Security: which local files data_load may take. The conversation's folders (folders.ts), its inbox, and its attachments by
// their exact path. The server reads with its own rights and the bot's common folder holds what other conversations
// left there, so nothing else on disk is a source.
import type { FileHandle } from "node:fs/promises";
import { realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, sep } from "node:path";

import { openBotFile, type SaveBotAttachmentInput } from "../bot-attachment.ts";
import { inSecretFolder, SECRET_FILE_REFUSAL } from "../secret-folder.ts";
import { DataFailure } from "./types.ts";

export interface OpenedDataFile { handle: FileHandle; path: string }
export interface DataFiles {
  roots(): readonly string[];
  /** Opened through the hardened resolver, so what is copied is the file that was checked. Rejects outside the places above. */
  open(path: string): Promise<OpenedDataFile>;
}

export function dataFiles(turn: Pick<SaveBotAttachmentInput, "roots" | "inbox" | "attached">): DataFiles {
  const { roots, inbox, attached } = turn;
  return {
    roots: () => roots,
    open: async (path) => {
      const { handle, path: opened } = await openBotFile({ path, roots, inbox, attached, maxBytes: Number.MAX_SAFE_INTEGER });
      return { handle, path: opened };
    },
  };
}

export type LocalSource = { kind: "file"; file: OpenedDataFile } | { kind: "folder"; roots: string[] };

const GLOB_SEGMENT = /[*?[\]]/;
const within = (child: string, root: string) => {
  const rest = relative(root, child);
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
};

/** One answer for a file that is missing outside and one that exists there, so a load never tells which. */
const outOfReach = (path: string, folder?: string) => new DataFailure({
  code: "source_not_found",
  message: `${path} is not among this conversation's files.`,
  hint: `data_load takes files in this conversation's folder, files attached here, and URLs. ${folder ? `Save or copy the file into ${folder} first.` : "Attach the file here first."}`,
});
const secret = () => new DataFailure({ code: "invalid_input", message: SECRET_FILE_REFUSAL });

/** The folder a pattern starts from: everything before its first wildcard. */
function patternBase(pattern: string): string {
  const parts = pattern.split(/[\\/]/);
  const first = parts.findIndex((part) => GLOB_SEGMENT.test(part));
  return parts.slice(0, first === -1 ? parts.length : first).join(sep) || sep;
}

export async function resolveLocalSource(files: DataFiles | undefined, path: string, folder: boolean): Promise<LocalSource> {
  if (!files) throw outOfReach(path);
  const roots = (await Promise.all(files.roots().map((root) => realpath(root).catch(() => null)))).filter((root): root is string => root !== null);
  const inside = (real: string) => {
    if (!roots.some((root) => within(real, root))) throw outOfReach(path, files?.roots().at(-1));
    if (inSecretFolder(real)) throw secret();
  };
  /** For a path that is not there: the folder it would be in, through any link, decides whether to say so. */
  const absent = async (from: string, message: string) => {
    let folder = from, place: string | null = null;
    while (!(place = await realpath(folder).catch(() => null)) && dirname(folder) !== folder) folder = dirname(folder);
    return place && roots.some((root) => within(place, root)) ? new DataFailure({ code: "source_not_found", message }) : outOfReach(path, files?.roots().at(-1));
  };
  const real = await realpath(path).catch(() => null);
  if (real && (await stat(real)).isDirectory()) {
    inside(real);
    return { kind: "folder", roots };
  }
  if (!real && (folder || GLOB_SEGMENT.test(path))) {
    const base = await realpath(patternBase(path)).catch(() => null);
    if (!base) throw await absent(patternBase(path), `No files found that match ${path}.`);
    inside(base);
    return { kind: "folder", roots };
  }
  try {
    return { kind: "file", file: await files.open(path) };
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "secret_file") throw secret();
    throw real ? outOfReach(path, files?.roots().at(-1)) : await absent(dirname(path), `${path} does not exist.`);
  }
}
