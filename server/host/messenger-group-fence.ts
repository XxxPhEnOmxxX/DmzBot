// What a turn in a messenger's group is held to in this server (spec 2026-12-27-96, section 5), whoever called the bot; and,
// held shorter still, one that answers someone outside only about a matter (spec 2026-12-27-97, section 4).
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

/** Of what the bot knows, nothing: its instructions and the matter are all it has there. */
export const MATTER_PARTS: ReadonlySet<string> = new Set();

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
export interface GroupFenceDeps {
  store: Pick<Store, "botByThread" | "taskByThread">;
  lines: Pick<WorkLinesHost, "registry">;
  respond(instanceId: string, threadId: string, requestId: string, answer: { behavior: "answer" | "deny"; message: string }): Promise<unknown>;
  /** Nothing waits for a person there any more. */
  release(threadId: string): void;
  decide(row: Parameters<typeof appendDecision>[1]): void;
  /** Whether who writes there is answered only about a matter: their link takes nobody else it does not know. */
  matterOnly?(threadId: string): boolean;
  /** Whether it is the work of a trigger of a group, which runs as a turn of that group does (spec 2026-12-27-99). */
  confinedTrigger?(threadId: string): boolean;
}

export function createGroupFence({ store, lines, respond, release, decide, matterOnly, confinedTrigger }: GroupFenceDeps) {
  /** A line that cannot be told counts as a group's. */
  function ofGroup(threadId: string): boolean {
    try {
      const line = lines.registry()?.lineOfThread(threadId);
      return line ? isGroupLine(line) : true;
    } catch { return true; }
  }
  /** Security: held to the matter alone, also when that cannot be read. */
  function apart(threadId: string): boolean {
    if (!isContactThread(store, threadId)) return false;
    try {
      const line = lines.registry()?.lineOfThread(threadId);
      if (line && isGroupLine(line)) return false;
      return matterOnly?.(threadId) ?? false;
    } catch { return true; }
  }
  function triggers(threadId: string): boolean {
    try { return confinedTrigger?.(threadId) === true; } catch { return true; }
  }
  const holds = (threadId: string): boolean => triggers(threadId) || (isContactThread(store, threadId) && (ofGroup(threadId) || apart(threadId)));
  return {
    holds,
    apart,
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
