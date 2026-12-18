// `team apply` and `team export` on a server in server mode (ADR 0010, 2026-12-17-42): only inside the container, on behalf of
// a named person. The command writes a ten-minute, single-use credential to identity.db, uses it in this process's memory
// as a bearer header on the container's own port, and ends it when it finishes. It is never in argv, the environment, a
// file, a log, the output or an error message.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import type { Permission } from "../../shared/identity/permissions.ts";
import { defaultDataDir } from "../data-dir.ts";
import { openIdentityDb } from "../identity/db.ts";
import { auditTeamEvent, endOperatorCredential, issueOperatorCredential } from "../identity/operator-credentials.ts";
import { readServerMode } from "../identity/server-mode.ts";
import { EXIT, flag, HeadlessError, usageError } from "./args.ts";
import type { HeadlessClient } from "./client.ts";
import type { VerbContext, VerbOutcome } from "./context.ts";
import { teamApplyVerb, teamExportVerb } from "./team-apply.ts";
import { loadTeamFile, type TeamFile } from "./team-file.ts";

export interface OperatorDeps {
  /** Tests: the data folder, instead of DMZ_DATA_DIR or the default one. */
  dataDir?: string;
}

/** What the person must hold before anything is written: the permissions of the routes the file's blocks use. */
export function neededForApply(file: TeamFile, flags: { prune?: boolean } = {}): Permission[] {
  const needs = new Set<Permission>(["bots.manage"]);
  if (file.bots.length) needs.add("bots.create");
  if (file.rooms.length) needs.add("rooms.create");
  // Engines write the keys; a bot's model or tool limits read the engines' list.
  if (file.engines.length || file.bots.some((bot) => bot.model || bot.tools)) needs.add("providers.manage");
  // A bot's tools with no model of its own read the workspace default; --prune can delete a room.
  if (file.bots.some((bot) => bot.tools && !bot.model)) needs.add("server.manage");
  if (flags.prune && file.teams.some((team) => team.prune)) needs.add("server.manage");
  return [...needs];
}

const example = (kind: "apply" | "export") => kind === "apply"
  ? "docker compose exec dmz dmzbot team apply FILE --as person@company.com"
  : "docker compose exec dmz dmzbot team export --out FILE --as person@company.com";

function dataDirOf(env: NodeJS.ProcessEnv, deps: OperatorDeps): string | null {
  try {
    return resolve(deps.dataDir ?? defaultDataDir(env));
  } catch {
    return null;
  }
}

const countsOf = (result: unknown, names: readonly string[]): Record<string, number> => {
  const record = (result ?? {}) as Record<string, unknown>;
  return Object.fromEntries(names.map((name) => [name, typeof record[name] === "number" ? record[name] as number : 0]));
};

/** Runs `team apply` or `team export` as the person `--as` names. `open` makes the HTTP client around the credential. */
export async function operatorTeamVerb(ctx: VerbContext, open: (credential: string) => Promise<HeadlessClient>, deps: OperatorDeps = {}): Promise<VerbOutcome> {
  const kind = ctx.verb === "team export" ? "export" : "apply";
  const email = flag(ctx.flags, "as")?.trim();
  if (!email) throw usageError(`team ${kind} needs --as EMAIL, the person it runs on behalf of: ${example(kind)}`);
  let file: TeamFile | undefined;
  if (kind === "apply") {
    const path = ctx.positionals[0];
    if (!path) throw usageError("name the team file: dmzbot team apply FILE (or - for the standard input)");
    if (ctx.flags.check === true && ctx.flags["dry-run"] === true) throw usageError("choose one of --dry-run and --check");
  } else if (!flag(ctx.flags, "out")?.trim()) {
    throw usageError("--out FILE|- is required (the team file to write; - is the standard output)");
  }
  const dataDir = dataDirOf(ctx.env, deps);
  if (!readServerMode(ctx.env) || !dataDir || !existsSync(join(dataDir, "identity.db"))) {
    throw new HeadlessError(`team ${kind} runs only inside the server container, on behalf of a person who manages bots: ${
      kind === "apply" ? "docker compose exec dmz dmzbot team apply FILE --as EMAIL" : "docker compose exec dmz dmzbot team export --out FILE --as EMAIL"}`, EXIT.notAllowed);
  }
  if (kind === "apply") {
    const path = ctx.positionals[0]!;
    file = path === "-" ? loadTeamFile(path, await ctx.io.readStdin()) : loadTeamFile(path);
  }
  const needs = kind === "apply" ? neededForApply(file!, { prune: ctx.flags.prune === true }) : (["bots.manage"] as Permission[]);

  const db = openIdentityDb(dataDir);
  let credential: string | undefined;
  try {
    const issued = issueOperatorCredential(db, { email, needs });
    if (issued.status === "lacks") {
      throw new HeadlessError(`${email} does not hold ${issued.missing.join(", ")}`, EXIT.notAllowed, "nothing was changed");
    }
    if (issued.status !== "ok") throw new HeadlessError(`${email} is not an active person of this server`, EXIT.notAllowed);
    credential = issued.credential;
    const operatorCtx: VerbContext = { ...ctx, client: () => open(issued.credential) };
    let outcome: VerbOutcome;
    try {
      outcome = kind === "apply" ? await teamApplyVerb(operatorCtx, file) : await teamExportVerb(operatorCtx);
    } catch (error) {
      if (error instanceof Error && error.message.includes(issued.credential)) error.message = error.message.split(issued.credential).join("«credential»");
      throw error;
    }
    const result = outcome.result as Record<string, unknown> | null;
    if (kind === "export") auditTeamEvent(db, "team.exported", issued.personId, countsOf(result, ["teams", "bots", "rooms", "skills"]));
    else if (result?.applied === true) auditTeamEvent(db, "team.applied", issued.personId, countsOf(result, ["created", "changed", "deleted"]));
    return outcome;
  } finally {
    try { if (credential) endOperatorCredential(db, credential); } finally { db.close(); }
  }
}
