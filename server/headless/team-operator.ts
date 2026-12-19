// `team apply` and `team export` on a server in server mode (ADR 0010, 2026-12-17-42): only inside the container, on behalf of
// a named person. The command writes a ten-minute, single-use credential to identity.db, uses it in this process's memory
// as a bearer header on the container's own port, and ends it when it finishes. It is never in argv, the environment, a
// file, a log, the output or an error message.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { defaultDataDir } from "../data-dir.ts";
import { effectivePermissions } from "../../shared/identity/permissions.ts";
import { openIdentityDb } from "../identity/db.ts";
import { auditTeamEvent, endOperatorCredential, issueOperatorCredential } from "../identity/operator-credentials.ts";
import { getPerson } from "../identity/people.ts";
import { getProfile } from "../identity/profiles.ts";
import { EXIT, flag, HeadlessError, usageError } from "./args.ts";
import type { HeadlessClient } from "./client.ts";
import type { VerbContext, VerbOutcome } from "./context.ts";
import { teamApplyVerb, teamExportVerb } from "./team-apply.ts";
import { loadTeamFile, type TeamFile } from "./team-file.ts";

export interface OperatorDeps {
  /** Tests: the data folder, instead of DMZ_DATA_DIR or the default one. */
  dataDir?: string;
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
  if (!dataDir || !existsSync(join(dataDir, "identity.db"))) {
    throw new HeadlessError(`team ${kind} runs only inside the server container, on behalf of a person who manages bots: ${
      kind === "apply" ? "docker compose exec dmz dmzbot team apply FILE --as EMAIL" : "docker compose exec dmz dmzbot team export --out FILE --as EMAIL"}`, EXIT.notAllowed);
  }
  if (kind === "apply") {
    const path = ctx.positionals[0]!;
    file = path === "-" ? loadTeamFile(path, await ctx.io.readStdin()) : loadTeamFile(path);
  }

  const db = openIdentityDb(dataDir);
  let credential: string | undefined;
  try {
    const issued = issueOperatorCredential(db, { email, needs: ["bots.manage"] });
    if (issued.status === "lacks") {
      throw new HeadlessError(`${email} does not hold ${issued.missing.join(", ")}`, EXIT.notAllowed, "nothing was changed");
    }
    if (issued.status !== "ok") throw new HeadlessError(`${email} is not an active person of this server`, EXIT.notAllowed);
    credential = issued.credential;
    const operatorCtx: VerbContext = { ...ctx, client: () => open(issued.credential) };
    let outcome: VerbOutcome;
    try {
      outcome = kind === "apply" ? await teamApplyVerb(operatorCtx, file, (needs) => {
        // The plan is the one --dry-run shows: only what it would write asks for more than bots.manage, before any write.
        const person = getPerson(db, issued.personId);
        const held = effectivePermissions(person?.profileId ? getProfile(db, person.profileId)?.permissions ?? new Set() : new Set());
        const missing = [...needs].filter((permission) => !held.has(permission));
        if (missing.length) throw new HeadlessError(`${email} does not hold ${missing.join(", ")}, which this file's plan needs`, EXIT.notAllowed, "nothing was changed");
      }) : await teamExportVerb(operatorCtx);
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

/** The fleet verbs that need `server.manage`: `bots pause`, `bots resume` and `stop --all` (decisions.md#pausar-e-parar-pelo-cli-com-operador). */
export function isOperatorFleetVerb(verb: string, flags: Record<string, unknown>): boolean {
  return verb === "bots pause" || verb === "bots resume" || ((verb === "stop" || verb === "bots stop") && flags.all === true);
}

const fleetExample = (verb: string) => `docker compose exec dmz dmzbot ${verb === "stop" || verb === "bots stop" ? `${verb} --all` : `${verb} (BOT… | --team NAME | --all)`} --as person@company.com`;

/** Runs one of those verbs as the person `--as` names, on the same ten-minute credential `team apply` uses. The activity
 * the server records (agents.work-paused, agents.work-resumed) is in that person's name. `run` is the verb itself. */
export async function operatorFleetVerb(ctx: VerbContext, open: (credential: string) => Promise<HeadlessClient>, run: (ctx: VerbContext) => Promise<VerbOutcome>, deps: OperatorDeps = {}): Promise<VerbOutcome> {
  const email = flag(ctx.flags, "as")?.trim();
  if (!email) throw usageError(`${ctx.verb} needs --as EMAIL, the person it runs on behalf of: ${fleetExample(ctx.verb)}`);
  const dataDir = dataDirOf(ctx.env, deps);
  if (!dataDir || !existsSync(join(dataDir, "identity.db"))) {
    throw new HeadlessError(`${ctx.verb} runs only inside the server container, on behalf of a person who manages the server: ${fleetExample(ctx.verb)}`, EXIT.notAllowed);
  }
  const db = openIdentityDb(dataDir);
  let credential: string | undefined;
  try {
    const issued = issueOperatorCredential(db, { email, needs: ["server.manage"] });
    if (issued.status === "lacks") throw new HeadlessError(`${email} does not hold ${issued.missing.join(", ")}`, EXIT.notAllowed, "nothing was changed");
    if (issued.status !== "ok") throw new HeadlessError(`${email} is not an active person of this server`, EXIT.notAllowed);
    credential = issued.credential;
    try {
      return await run({ ...ctx, client: () => open(issued.credential) });
    } catch (error) {
      if (error instanceof Error && error.message.includes(issued.credential)) error.message = error.message.split(issued.credential).join("«credential»");
      throw error;
    }
  } finally {
    try { if (credential) endOperatorCredential(db, credential); } finally { db.close(); }
  }
}
