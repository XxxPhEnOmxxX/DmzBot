import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { basename, join, relative } from "node:path";

const MAX_LINES = 200;

/** Says what is still in a folder a test expected gone, and who may be writing there; "" when the folder is gone.
 * Names, sizes and times only, never a file's content or a process's environment; a command line may carry a
 * token, so of it only the executable's name and the paths under the folder are shown. */
export async function leftoverReport(dir: string, againAfterMs = 500): Promise<string> {
  if (!entry(dir)) return "";
  const first = snapshot(dir);
  await new Promise((done) => setTimeout(done, againAfterMs));
  return [`${dir} is still there`, ...first, `after ${againAfterMs} ms:`, ...snapshot(dir)].join("\n");
}

function entry(path: string) {
  try { return lstatSync(path); } catch { return null; }
}

function snapshot(dir: string): string[] {
  const files: string[] = [];
  const walk = (path: string) => {
    const stat = entry(path);
    if (!stat || files.length >= MAX_LINES) return;
    files.push(`  ${relative(dir, path) || "."}${stat.isDirectory() ? "/" : ""} ${stat.size} B, mtime ${stat.mtime.toISOString()}`);
    if (!stat.isDirectory()) return;
    try { for (const name of readdirSync(path)) walk(join(path, name)); }
    catch (error) { files.push(`  (not listed: ${(error as NodeJS.ErrnoException).code})`); }
  };
  walk(dir);
  return [`listed at ${new Date().toISOString()}:`, ...(files.length ? files : ["  (gone)"]), "processes naming it:", ...processes(dir)];
}

/** Linux only: elsewhere there is no /proc to read. */
function processes(dir: string): string[] {
  let pids: string[];
  try { pids = readdirSync("/proc").filter((name) => /^\d+$/.test(name)); } catch { return ["  (no /proc)"]; }
  const found = pids.flatMap((pid) => {
    try {
      const args = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
      let cwd = "";
      try { cwd = readlinkSync(`/proc/${pid}/cwd`); } catch {}
      const paths = args.flatMap((arg) => pathsUnder(dir, arg));
      if (!paths.length && !cwd.startsWith(dir)) return [];
      return [`  ${pid} ${basename((args[0] ?? "?").split(" ")[0])} ${paths.join(" ")}`.trimEnd()];
    } catch { return []; }
  });
  return found.length ? found : ["  (none)"];
}

/** The path itself, not the argument around it, which may be a whole script or config. */
function pathsUnder(dir: string, arg: string): string[] {
  return arg.split(dir).slice(1).map((rest) => dir + /^[^\s"',;:=]*/.exec(rest)![0]);
}
