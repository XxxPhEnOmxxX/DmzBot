// When a notice is answered beside its subject's own conversation (work-lines/busy-line.ts), and when that session ends:
// with its turn, unless another notice of the subject is already in the queue and would join it.
import type { EventChannels } from "../event-channels/store.ts";
import type { RoutineRun } from "../routines.ts";
import type { SubjectWork } from "../routine-lanes.ts";
import { whenBusy } from "../work-lines/busy-line.ts";
import type { Outcome } from "../work-lines/lines.ts";
import type { EventChannelThreads } from "./event-channel-thread.ts";

type End = Exclude<Outcome, "handed-over">;
type OfSubject = Pick<RoutineRun, "webhookId" | "subjectRef" | "batchRef" | "botId">;

export interface BesideDeps {
  /** `features.singleLine`. Off, every channel makes what comes for a busy subject wait, whatever it says. */
  singleLine(): boolean;
  channels: Pick<EventChannels, "onBusy" | "runsToBegin">;
  threads: Pick<EventChannelThreads, "whereTo" | "turnEnded" | "besides">;
  /** A turn, of a run or not, is going on in this conversation. */
  works(botId: string, threadId: string): boolean;
  /** Whether a run has this conversation, begun or to be tried again. */
  taken(threadId: string): boolean;
  /** The bot a run is for. */
  botOf(run: string): string | undefined;
}

export function createBeside({ singleLine, channels, threads, works, taken, botOf }: BesideDeps) {
  type Kept = { channel: string; subject: string; bot: string };
  /** Another notice of the subject is about to join it: one passed on to another bot is not. */
  const joined = ({ channel, subject, bot }: Kept): boolean => channels.runsToBegin(channel, subject).some((run) => botOf(run) === bot);
  /** Sessions whose turn ended while another notice was to join them, and what came of that turn. */
  const kept = new Map<string, Kept & { outcome: End }>();
  return {
    /** The subject's own conversation with this bot, where what comes while it works is answered beside it; null when there
     * is none, the channel says to wait, or the single line is off. */
    subjectWork({ webhookId, subjectRef, batchRef, botId }: OfSubject): SubjectWork | null {
      if (!singleLine() || webhookId === undefined || subjectRef === undefined || batchRef === undefined || whenBusy(channels.onBusy(webhookId, subjectRef), true) !== "beside") return null;
      const at = threads.whereTo({ channel: webhookId, subject: subjectRef }, botId);
      return at && "thread" in at ? { thread: at.thread, works: works(botId, at.thread) } : null;
    },
    /** The turn of a run ended for good in this conversation. */
    ended(thread: string, { webhookId, subjectRef, botId, beside }: Pick<RoutineRun, "webhookId" | "subjectRef" | "botId" | "beside">, outcome: End): void {
      const of = beside && webhookId !== undefined && subjectRef !== undefined ? { channel: webhookId, subject: subjectRef, bot: botId } : null;
      if (of && joined(of)) kept.set(thread, { ...of, outcome });
      else threads.turnEnded(thread, outcome);
    },
    /** What was to join one of them went elsewhere, or was let go: that one is over. */
    settle(): void {
      for (const [thread, one] of kept) {
        if (taken(thread)) kept.delete(thread);
        else if (!joined(one)) { kept.delete(thread); threads.turnEnded(thread, one.outcome); }
      }
    },
    /** After a stop, which forgot them. */
    start(): void {
      for (const one of threads.besides()) if (!taken(one.thread)) kept.set(one.thread, { ...one, outcome: "done" });
      this.settle();
    },
  };
}
