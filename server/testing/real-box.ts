// The suites whose fake engine runs inside a real bubblewrap box. Security invariant: they are what proves a protection, so
// they never skip in silence. A box that does not start fails them; only these skip, and the end of the run says so
// (global-setup.ts): another system, a worktree whose node_modules is a link to another checkout's (the box shows this
// one only, so the engine cannot start in there), and CI's own shards, which have no bubblewrap: its bot box job runs
// these and fails if one skipped (scripts/ci-suites-ran.mjs).
import { appendFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { detectBox } from "../bot-box/detect.ts";
import { SKIPPED_SUITES } from "./global-setup.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Whether `root`'s node_modules is really a folder outside it. */
export function modulesElsewhere(root: string): boolean {
  let path: string;
  try { path = relative(realpathSync(root), realpathSync(join(root, "node_modules"))); } catch { return false; }
  return path.startsWith("..") || isAbsolute(path);
}

export function whySkipped(here: { platform: string; elsewhere: boolean; box: boolean; ci: boolean }): string | null {
  if (here.platform !== "linux") return "bubblewrap is Linux only";
  if (here.elsewhere) return "node_modules is a link to another checkout, which the box does not show; run it in a tree with its own";
  return !here.box && here.ci ? "no bubblewrap on this CI shard; the bot box job runs it" : null;
}

/** For `describe.skipIf(skip)` and its title; `tools` throws when the box did not start. */
export function realBox(suite: string) {
  const detection = detectBox({ env: { ...process.env, DMZ_BOT_BOX: "1" } });
  const tools = detection.box === "bwrap" ? detection.tools : null;
  const why = whySkipped({ platform: process.platform, elsewhere: modulesElsewhere(ROOT), box: tools !== null, ci: /^(1|true)$/i.test(process.env.CI ?? "") });
  if (why) appendFileSync(join(tmpdir(), SKIPPED_SUITES), `${JSON.stringify({ suite: basename(fileURLToPath(suite)), why })}\n`);
  return {
    skip: why !== null,
    title: why ? `skipped: ${why}` : tools ? "bubblewrap works here" : `the box did not start: ${detection.reason}`,
    tools: () => {
      if (!tools) throw new Error(`The box did not start, so nothing here is proven: ${detection.reason}`);
      return tools;
    },
  };
}
