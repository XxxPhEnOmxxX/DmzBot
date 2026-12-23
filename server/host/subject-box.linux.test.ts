// Two subjects of one bot in a real box, where one can run (as team-box-scope.linux.test.ts): a process the bot's
// conversations share opens its own subject's folder alone.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, expect, it } from "vitest";

import { layerId } from "../audience.ts";
import { detectBox } from "../bot-box/detect.ts";
import { bwrapArgs, planBox } from "../bot-box/plan.ts";
import { personKeyOf } from "../person-key.ts";
import type { TaskRecord } from "../store.ts";
import { createCloudTeamHost } from "./cloud-team-host.ts";
import { createTeamBoxScope } from "./team-box-scope.ts";

const detection = detectBox({ env: { ...process.env, DMZ_BOT_BOX: "1" } });
const available = detection.box === "bwrap" && detection.tools !== null;
const root = mkdtempSync(join(tmpdir(), "dmz-subject-box-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

it.skipIf(!available).each([true, false])("a subject's shell reads its own folder and notes, not another subject's (shared process: %s)", (sharedProcess) => {
  const home = join(root, "home"), dataDir = join(home, ".dmzbot");
  const tasks = ["s-1", "s-2"].map((threadId) => ({ threadId, openedBy: { kind: "channel", botId: "bot-a", name: "A", at: 1 } })) as unknown as TaskRecord[];
  const bot = { id: "bot-a", createdBy: personKeyOf("owner"), tasks };
  const { audienceOf } = createCloudTeamHost({ dataDir, starters: new Map(), markers: new Set(), store: { groupByThread: () => undefined, botByThread: () => bot as never } });
  const files = (threadId: string) => [join(dataDir, "task-workspaces", "bot-a", threadId, "file.md"), join(dataDir, "workspaces", layerId("bot-a", audienceOf(threadId)), "memory", "threads", `${threadId}.md`)];
  for (const { threadId } of tasks) for (const file of files(threadId)) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, `${threadId}: sardine\n`); }
  const audience = createTeamBoxScope({ audienceOf, bots: () => [bot] })({ threadId: "s-2", botId: "bot-a", sharedProcess });
  const env = { HOME: home, PATH: "/usr/bin:/bin" };
  const plan = planBox({ dataDir, home, codeRoots: [], engineRoots: [], bridges: [] }, { command: "/bin/sh", args: [], cwd: dirname(files("s-2")[0]!), env, ...(audience ? { audience } : {}),
    rw: [join(dataDir, "workspaces", layerId("bot-a", audienceOf("s-2")))], ...(sharedProcess ? { botThreads: true } : {}) });
  const script = [...files("s-1"), ...files("s-2")].map((file) => `cat "${file}" || echo REFUSED`).join("\n");
  const { stdout } = spawnSync(detection.tools!.bwrap, [...bwrapArgs(plan), "--", "/bin/sh", "-c", script], { env, encoding: "utf8", timeout: 30_000 });
  expect(stdout.trim().split("\n")).toEqual(["REFUSED", "REFUSED", "s-2: sardine", "s-2: sardine"]);
}, 60_000);
