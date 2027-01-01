// What a refused AI does to the rest of the server (provider-refusals.ts decides which): the list shows it unavailable
// with the reason, a turn is turned away before its program starts, the managers of providers are told once per change,
// and unattended work leaves its line and tells its responsible once per run.
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

import type { ServerErrorBody } from "../../shared/server-text.ts";
import type { EngineCliReasonCode } from "../../shared/engine-cli-reason.ts";
import { botBox } from "../bot-box/box.ts";
import { signInFilePresent, signInFileShown } from "../bot-box/sign-in-masks.ts";
import { TurnNotStartedError, type InstanceConfigMap, type ProviderSnapshot } from "../contracts.ts";
import { claudeTokenHeld } from "../drivers/claude-token.ts";
import { chatgptPlanHeld } from "../drivers/codex-plan-box.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import { serverLine } from "../server-lines.ts";
import { userError, userErrorFields } from "../user-errors.ts";
import type { AgentDenialsHost } from "./agent-denials.ts";
import { createProviderRefusals, onProviderAnswer, type ProviderRefusalReason } from "./provider-refusals.ts";

const KEY = {
  login: { error: "serverError.providers.login", line: "server.providers.refused.login", reasonCode: "provider-login" },
  "login-file": { error: "serverError.providers.loginFile", line: "server.providers.refused.loginFile", reasonCode: "provider-login-file" },
  "unprotected-key": { error: "serverError.providers.unprotectedKey", line: "server.providers.refused.unprotectedKey", reasonCode: "provider-unprotected-key" },
  undeclared: { error: "serverError.providers.undeclared", line: "server.providers.refused.undeclared", reasonCode: "provider-undeclared" },
  "no-key": { error: "serverError.providers.noKey", line: "server.providers.refused.noKey", reasonCode: "provider-no-key" },
  "key-refused": { error: "serverError.providers.keyRefused", line: "server.providers.refused.keyRefused", reasonCode: "provider-key-refused" },
} as const satisfies Record<ProviderRefusalReason, { error: string; line: string; reasonCode: EngineCliReasonCode }>;

/** A Claude does not run again by the file leaving alone: it takes its token in Settings next. */
const CLAUDE_LOGIN_FILE = { error: "serverError.providers.claudeLoginFile", line: "server.providers.refused.claudeLoginFile", reasonCode: "provider-claude-login-file" } as const;

export interface ProviderRefusalsHostDeps {
  dataDir: string;
  instances(): InstanceConfigMap;
  engineName(instanceId: string): string;
  registry: { refuses(of: (instanceId: string) => ProviderSnapshot | undefined): void };
  /** Read when a notice goes out: the server makes them after this host. */
  people(): { managersOfProviders(): string[] };
  inbox(): { deliver(to: string, delivery: { kind: "message"; from: { name: string; botId?: string }; text: string; title: string; notify: "incident" }): unknown };
  language(person: string): string | undefined;
  automations(): Pick<AgentDenialsHost, "log">;
  /** The run the conversation's turn was started by and what it runs for, when no person started the turn. */
  unattendedRun(threadId: string, generation: string): { runId: string; subject: Parameters<AgentDenialsHost["log"]["record"]>[0]["subject"] } | null;
}

/** The subscriptions whose credential the server holds and hands to a bot only through the broker. */
export const subscriptionHeld = (instance: Parameters<typeof claudeTokenHeld>[0], dataDir: string): boolean =>
  claudeTokenHeld(instance, dataDir) || chatgptPlanHeld(instance, dataDir);

export function createProviderRefusalsHost(deps: ProviderRefusalsHostDeps) {
  const store = createProviderCredentialStore(deps.dataDir);
  const isClaude = (instanceId: string) => deps.instances()[instanceId]?.driver === "claudeAgent";
  const keyOf = (instanceId: string, reason: ProviderRefusalReason) => (reason === "login-file" && isClaude(instanceId) ? CLAUDE_LOGIN_FILE : KEY[reason]);
  const notify = (person: string, instanceId: string, reason: ProviderRefusalReason, botId?: string) => {
    const language = deps.language(person);
    deps.inbox().deliver(person, {
      kind: "message", from: { name: "DmzBot", ...(botId ? { botId } : {}) }, notify: "incident",
      title: serverLine(language, "server.providers.refusedTitle"),
      text: serverLine(language, keyOf(instanceId, reason).line, { name: deps.engineName(instanceId), path: refusals.of(instanceId)?.path ?? "" }),
    });
  };
  // Security: a notice that fails never fails the turn or the request that found the refusal.
  const attempt = (run: () => void) => { try { run(); } catch (error) { console.error("providers: a refusal could not be told", error); } };
  const refusals = createProviderRefusals({
    file: join(deps.dataDir, "providers", "provider-refusals.json"),
    instances: deps.instances,
    boxed: () => botBox.enabled(),
    loginFilePresent: (driver) => signInFilePresent(driver, homedir()),
    loginFile: (driver) => signInFileShown(driver, homedir()),
    serverSubscription: (instance) => subscriptionHeld(instance, deps.dataDir),
    keyState: (instanceId, declaration) => store.state(instanceId, declaration),
    tell: (instanceId, reason) => attempt(() => { for (const person of deps.people().managersOfProviders()) notify(person, instanceId, reason); }),
  });
  onProviderAnswer((instanceId, status, threadId) => attempt(() => refusals.answered(instanceId, status, threadId)));

  /** The words for an AI that may not be chosen or run now; null when it may. */
  const words = (instanceId: string): (ServerErrorBody & { reason: ProviderRefusalReason }) | null => {
    const refusal = refusals.of(instanceId);
    return refusal?.blocks ? { ...userError(keyOf(instanceId, refusal.reason).error, { name: deps.engineName(instanceId), path: refusal.path ?? "" }), reason: refusal.reason } : null;
  };
  deps.registry.refuses((instanceId) => {
    const refused = words(instanceId);
    return refused ? { state: "unavailable", reason: refused.error, reasonCode: { code: keyOf(instanceId, refused.reason).reasonCode, params: { engineName: deps.engineName(instanceId), path: refusals.of(instanceId)?.path ?? "" } } } : undefined;
  });

  return {
    ...refusals,
    /** The server holds this AI's subscription token, so a sign-in it refuses is that token's. */
    tokenHeld(instanceId: string): boolean {
      const instance = deps.instances()[instanceId];
      return instance !== undefined && subscriptionHeld({ ...instance, instanceId }, deps.dataDir);
    },
    /** Once at start: an AI a sign-in file keeps from running is said in the server's log, with what to do. */
    logBlocked(): void {
      for (const instanceId of Object.keys(deps.instances())) {
        const path = refusals.of(instanceId)?.path;
        const next = isClaude(instanceId) ? ", then save the Claude token in Settings → AI → Providers" : "";
        if (path) console.warn(`providers: ${instanceId} can't run: a sign-in file on this server (${path}) would be readable by its bots; remove or rename it${next}`);
      }
    },
    /** For a route or a tool that would choose the AI. */
    refusalOfChoice(instanceId: string): ServerErrorBody | null {
      const refused = words(instanceId);
      if (!refused) return null;
      const { reason: _reason, ...body } = refused;
      return body;
    },
      /** Who answers in a room for a refused AI: the first of the bot's own backups that may run, as in a chat of its own.
     * Null when the AI may run, or none of them can. */
    backupFor<T extends { instanceId: string }>(selection: { instanceId: string }, backups: readonly T[], usable: (backup: T) => boolean): T | null {
      if (!words(selection.instanceId)) return null;
      attempt(() => refusals.report(selection.instanceId));
      return backups.find((backup) => !words(backup.instanceId) && usable(backup)) ?? null;
    },
    /** The room's line saying who answered instead. */
    backupRow(from: string, to: string, language: string | undefined): { name: string; ok: true } {
      return { name: `recovery: ${serverLine(language, "server.providers.backup", { from: deps.engineName(from), to: deps.engineName(to) })}`, ok: true };
    },
    /** Before a turn's program starts: throws a turn that did not start, which the bot's backup answers. Not a sign-out,
     * which would tell the person to sign in again. */
    startTurn(turn: { botId: string; threadId: string; generation: string; actor?: string }, instanceId: string): void {
      refusals.turnStarted(turn.threadId);
      const refused = words(instanceId);
      if (!refused) return;
      attempt(() => refusals.report(instanceId));
      attempt(() => {
        const run = deps.unattendedRun(turn.threadId, turn.generation);
        if (!run) return;
        const { log } = deps.automations();
        log.record({ at: Date.now(), type: "provider-refused", subject: run.subject, runId: run.runId, threadId: turn.threadId, reason: refused.reason, ...(turn.actor ? { responsible: turn.actor } : {}), needsAttention: true });
        if (turn.actor && log.claimNotice(`provider:${run.runId}`)) notify(turn.actor, instanceId, refused.reason, turn.botId);
      });
      throw Object.assign(new TurnNotStartedError(`provider-refused-${randomUUID()}`, refused.error), userErrorFields(refused));
    },
  };
}
