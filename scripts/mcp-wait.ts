// How a finished wait on a conversation reads: the job's state and the messages come from two requests, so they are
// checked against each other before the wait answers.
import { isRecord } from "./mcp-message-projection.ts";

type Rec = Record<string, any>;
interface Waited { job: Rec; timedOut: boolean }

/** How many times the job may move again between the two reads before the wait answers with what it has. */
const REREADS = 3;

function messageNeedsInput(message: Record<string, any>): boolean {
  const card = isRecord(message.card) && message.card.requestId && !message.card.answered && !message.card.dismissed && !message.card.expired && !message.card.quotaSwitch; // a quota-switch offer follows a turn that already failed
  const connector = isRecord(message.connector) &&
    !message.connector.dismissed &&
    !message.connector.resumed &&
    message.connector.status !== "connected";
  const secret = isRecord(message.secret) && !message.secret.provided && !message.secret.dismissed && !message.secret.superseded;
  const signIn = isRecord(message.signIn) && !message.signIn.done && !message.signIn.cancelled && !message.signIn.superseded && !message.signIn.answeredInChat;
  return Boolean(card || connector || secret || signIn);
}

function dispatchFailedAfterLatestUser(messages: Array<Record<string, any>>): boolean {
  const lastUser = messages.findLastIndex((message) => message.role === "user");
  const turnMessages = messages.slice(lastUser + 1);
  // Only an explicit terminal receipt overrides prose. Existing providers
  // also emit diagnostics on intentional cancellation, which remain settled.
  if (turnMessages.some((message) => message.tool?.terminal === true && message.tool.ok === false)) return true;
  if (turnMessages.some((message) => message.role === "bot" && message.kind === "text" && message.text?.trim())) {
    return false;
  }
  return turnMessages.some(
    (message) =>
      message.kind === "activity" &&
      message.tool?.ok === false &&
      typeof message.tool?.name === "string" &&
      /^error:/i.test(message.tool.name.trim()),
  );
}

/** The words callers branch on: an ended conversation is settled unless an open card waits on the person, its engine died
 * or went silent, or its dispatch failed after the last message. The job's own `state` is the other reading (a lead whose
 * work failed is failed there). */
function statusOf({ job, timedOut }: Waited, raw: Rec[]): string {
  const activity = job.conversation?.activity;
  return job.state === "needs-input" || raw.some(messageNeedsInput) ? "needs-user" : timedOut ? "timed-out"
    : activity === "dead" ? "failed" : activity === "no-signal" ? "stalled" : dispatchFailedAfterLatestUser(raw) ? "failed" : "settled";
}

/** The end of a wait. A failed turn that DmzBot tries again by itself can put its new request between the two reads, and
 * the messages then show no failure after it. So where the messages and the job disagree on how it ended, or a request
 * came after the job was read (it is idle for a moment before the new try), the job is read once more, and if it moved
 * the wait goes on. Where they agree, nothing more is asked. */
export async function settledEnd<Tail extends { raw: Rec[] }>(
  first: Waited, readTail: () => Promise<Tail>, waitAgain: (known: Rec) => Promise<Waited>,
): Promise<{ job: Rec; tail: Tail; status: string }> {
  let waited = first;
  for (let reread = 0; ; reread++) {
    const tail = await readTail();
    const status = statusOf(waited, tail.raw), { job } = waited;
    const askedSince = tail.raw.some((message) => message.role === "user" && Number(message.at) >= Number(job.now));
    const agree = waited.timedOut || !askedSince && (status === "settled") === (job.state === "completed" || job.state === "idle");
    if (agree || reread === REREADS) return { job, tail, status };
    const next = await waitAgain(job);
    if (next.job.version === job.version) return { job, tail, status };
    waited = next;
  }
}
