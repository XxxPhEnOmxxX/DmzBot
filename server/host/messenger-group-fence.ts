// What a turn in a messenger's group is held to in this server (spec 2026-12-27-96, section 5), whoever called the bot.
// Security invariants: a conversation with someone outside whose line cannot be told is held as a group's; the tools and the
// parts of the prompt are closed lists; and nobody is asked there for what the engine wants, which is refused at once.
import type { appendDecision } from "../decision-log.ts";
import type { RuntimeEvent } from "../contracts.ts";
import type { Store } from "../store.ts";
import { isContactThread } from "./messenger-contact.ts";
import { isGroupLine } from "./messenger-group.ts";
import { NOT_IN_GROUP } from "./messenger-group-reach.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

/** Of what a turn mounts: DmzBot's own tools, each asked by the server, and the engine's hooks. */
export const GROUP_TOOLS: ReadonlySet<string> = new Set(["agents", "hooks"]);
/** What the bot knows in common; nothing of a person, of its other conversations or of its other work. */
export const GROUP_PARTS: ReadonlySet<string> = new Set(["coordination", "section-context", "team-memory", "memory-rules", "memory", "skills", "playbooks"]);

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
export interface GroupFenceDeps {
  store: Pick<Store, "botByThread" | "taskByThread">;
  lines: Pick<WorkLinesHost, "registry">;
  respond(instanceId: string, threadId: string, requestId: string, answer: { behavior: "answer" | "deny"; message: string }): Promise<unknown>;
  /** Nothing waits for a person there any more. */
  release(threadId: string): void;
  decide(row: Parameters<typeof appendDecision>[1]): void;
}

export function createGroupFence({ store, lines, respond, release, decide }: GroupFenceDeps) {
  function holds(threadId: string): boolean {
    if (!isContactThread(store, threadId)) return false;
    try {
      const line = lines.registry()?.lineOfThread(threadId);
      return line ? isGroupLine(line) : true;
    } catch { return true; }
  }
  return {
    holds,
    /** True: it was one of a group's, and is refused. */
    answers(event: RequestOpened, asker: { id: string; name: string; modelSelection: { instanceId: string } }): boolean {
      const { threadId, requestId, requestType, tool, summary } = event;
      if (!holds(threadId)) return false;
      decide({ threadId, requestId, botId: asker.id, botName: asker.name, tool, summary, decision: "auto-denied", source: "group", unattended: true });
      void (async () => {
        if (requestId !== undefined) await respond(event.providerInstanceId ?? asker.modelSelection.instanceId, threadId, requestId, { behavior: requestType === "question" ? "answer" : "deny", message: NOT_IN_GROUP });
        release(threadId);
      })().catch(() => console.error("messengers: a request in a group could not be refused."));
      return true;
    },
  };
}
export type GroupFence = ReturnType<typeof createGroupFence>;
