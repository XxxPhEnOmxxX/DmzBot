// The background skill review as this server runs it: which conversations it may review, what it reads of each, and how
// far a change goes on its own.
import { join } from "node:path";

import type { RuntimeEvent } from "../contracts.ts";
import { appendDecision } from "../decision-log.ts";
import type { DirectApply } from "../direct-apply.ts";
import { reviewSignal, toolRecovered } from "../review-signals.ts";
import { createRoutineReviewGate, lineApplyLevel, reviewApplyLevel } from "../routine-review-gate.ts";
import type { RoutineManager } from "../routines.ts";
import { learnSource } from "../skill-learn.ts";
import { previousSkillVersion } from "../skill-request-card.ts";
import { createSkillReview, REVIEW_SOURCE, type SkillReviewDeps, turnToolSteps } from "../skill-review.ts";
import { listSkills, readSkillFile, rejectStagedSkillWrite, stageSkillWrite } from "../skills.ts";
import type { BotRecord, Store } from "../store.ts";
import type { createLineReview } from "./line-review.ts";
import type { SkillsLibraryHost } from "./skills-library.ts";

type Staged = Exclude<ReturnType<typeof stageSkillWrite>, { error: string }>;

export interface SkillReviewHostDeps extends Pick<SkillReviewDeps, "enabled" | "threshold" | "engine" | "busy"> {
  dataDir: string;
  store: Store;
  routines(): Pick<RoutineManager, "runForThread"> | null;
  skills(): Pick<SkillsLibraryHost, "reviewSkills" | "sharedSha" | "editable" | "applyReviewUpdate">;
  line: ReturnType<typeof createLineReview>;
  isLine(threadId: string): boolean;
  owned(botId: string, threadId: string): { group?: unknown } | null | undefined;
  appliesDirectly(botId: string, threadId: string): DirectApply | null;
  holds(botId: string, threadId: string): boolean;
  isUnattended(botId: string, threadId: string): boolean;
  isInternalTurn(threadId: string): boolean;
  mayPropose(botId: string, threadId: string): { ok: true } | { ok: false; error: string };
  propose(args: { botId: string; threadId: string; staged: Staged }): { requestId: string; summary: string };
  /** `alone`: the skill stays this bot's, whatever the library does with a new one. */
  applyOwn(bot: BotRecord, threadId: string, staged: Staged, direct: DirectApply, alone: boolean): { error: string } | object;
}

export function createSkillReviewHost(deps: SkillReviewHostDeps) {
  const { store, dataDir } = deps;
  const gate = createRoutineReviewGate({ statePath: join(dataDir, "skill-review-routines.json") });
  const runOf = (threadId: string) => deps.routines()?.runForThread(threadId);
  /** What is reviewed at most once a day: a routine or a channel, or a bot's lines that no run opened. */
  const daily = (botId: string, threadId: string): string | null => runOf(threadId)?.routineId ?? (deps.isLine(threadId) ? `line:${botId}` : null);

  const review = createSkillReview({
    enabled: deps.enabled,
    threshold: deps.threshold,
    bot: (botId) => store.bot(botId) ?? undefined,
    engine: deps.engine,
    busy: deps.busy,
    claim: (botId, threadId) => { const once = daily(botId, threadId); return once === null || gate.take(once); },
    transcript: (botId, threadId) => {
      const owned = deps.owned(botId, threadId);
      if (!owned) return null;
      const line = deps.line.of(botId, threadId);
      // Security: a line that cannot be read is not reviewed as if it were a person's conversation.
      if (line === null) return null;
      return { messages: store.activePath(threadId), room: Boolean(owned.group), ...(line === "none" ? {} : { line }) };
    },
    skills: (botId) => deps.skills().reviewSkills(botId, listSkills(botId).map((skill) => ({
      name: skill.name,
      description: skill.description,
      editable: skill.editable,
      enabled: skill.enabled,
      ...(skill.archived ? { archived: true as const } : {}),
      sha256: skill.sha256,
      ...(skill.editable ? { body: readSkillFile(botId, skill.name) } : {}),
    }))),
    currentSha: (botId, name) => listSkills(botId).find((skill) => skill.name === name)?.sha256 ?? deps.skills().sharedSha(botId, name),
    apply: (botId, threadId, change) => {
      const bot = store.bot(botId);
      if (!bot) return { ok: false, error: "unknown bot" };
      const update = change.action === "update", library = update && deps.skills().editable(botId, change.name), isLine = deps.isLine(threadId);
      const noUndo = update && !library && !previousSkillVersion(botId, { action: "update", name: change.name }), applies = deps.appliesDirectly(botId, threadId);
      const direct = isLine ? lineApplyLevel(applies, { noUndo, shared: library || listSkills(botId).some((skill) => skill.name === change.name && skill.allBots === true) })
        : reviewApplyLevel(applies, Boolean(runOf(threadId)), deps.holds(botId, threadId), noUndo);
      if (!direct) return { ok: false, error: "this conversation cannot apply skill changes without review" };
      if (direct !== "propose" && library) return deps.skills().applyReviewUpdate(bot, threadId, change, direct);
      const staged = stageSkillWrite(botId, {
        action: change.action,
        targetName: update ? change.name : undefined,
        files: [{ path: "SKILL.md", content: change.skillMd }],
        gist: change.gist || undefined,
        source: learnSource(REVIEW_SOURCE),
      });
      if ("error" in staged) return { ok: false, error: staged.error };
      if (direct === "propose") {
        const room = deps.mayPropose(botId, threadId);
        if (!room.ok) { rejectStagedSkillWrite(botId, staged.id); return { ok: false, error: room.error }; }
        const card = deps.propose({ botId, threadId, staged });
        appendDecision(dataDir, { threadId, requestId: card.requestId, botId, botName: bot.name, tool: "stage_skill", summary: card.summary, decision: "card-shown", source: "skill" });
        return { ok: true };
      }
      const applied = deps.applyOwn(bot, threadId, staged, direct, isLine);
      return "error" in applied ? { ok: false, error: String(applied.error) } : { ok: true };
    },
    statePath: join(dataDir, "skill-review.json"),
    log: (line) => console.log(line),
  });

  return {
    review,
    turnCompleted(event: Extract<RuntimeEvent, { type: "turn.completed" }>): void {
      const { threadId, turnId } = event;
      if (!turnId) return;
      const messages = store.activePath(threadId);
      const reply = messages.findLast((message) => message.role === "bot" && message.kind === "text" && message.turnId === turnId);
      const room = store.groupByThread(threadId);
      const bot = room ? (reply?.from ? store.bot(reply.from.botId) : undefined) : store.botByThread(threadId);
      if (!bot) return;
      const counts = event.ok && Boolean(reply?.text?.trim()) && !deps.isInternalTurn(threadId), run = runOf(threadId), isLine = deps.isLine(threadId);
      // Security: whoever writes in a line asks for no review; only what the tools did counts.
      const signal = !counts ? null : !isLine ? reviewSignal(messages, turnId, bot.id, Boolean(room)) : toolRecovered(messages, turnId, bot.id, false) ? "tool-recovery" : null;
      const once = daily(bot.id, threadId);
      const allowed = once !== null ? Boolean(signal) && gate.open({ routineId: once, prompt: run?.prompt, turnText: reply?.text }) : !deps.isUnattended(bot.id, threadId);
      if (counts && allowed) review.noteTurn(bot.id, threadId, turnToolSteps(messages, turnId, bot.id, Boolean(room)), signal);
      review.botSettled(bot.id);
    },
  };
}
