import { auth } from "./auth.ts";
import { body } from "./body.ts";
import type { ChannelLists } from "./contract.ts";
import { distribute } from "./distribute.ts";
import { kinds } from "./kinds.ts";
import { decide } from "./nodes/decide.ts";
import { source } from "./nodes/source.ts";
import { split } from "./nodes/split.ts";
import { state } from "./nodes/state.ts";
import { subject } from "./nodes/subject.ts";
import { wait } from "./nodes/wait.ts";
import { wake } from "./nodes/wake.ts";
import { above } from "./operators/above.ts";
import { absent } from "./operators/absent.ts";
import { below } from "./operators/below.ts";
import { changed } from "./operators/changed.ts";
import { equals } from "./operators/equals.ts";
import { filled } from "./operators/filled.ts";
import { isIn } from "./operators/in.ts";
import { notEquals } from "./operators/not-equals.ts";
import { notIn } from "./operators/not-in.ts";
import { isNull } from "./operators/null.ts";
import { pages } from "./pages.ts";
import { pollCalls } from "./poll-calls.ts";
import { read } from "./read.ts";
import { bot } from "./signals/bot.ts";
import { failed } from "./signals/failed.ts";
import { unanswered } from "./signals/unanswered.ts";
import { poll } from "./sources/poll.ts";
import { webhook } from "./sources/webhook.ts";
import { verify } from "./verify.ts";

/** Written out, not read from the folder, so a type left out shows in review. */
export const channelLists: ChannelLists = {
  nodes: [source, split, subject, decide, state, wait, wake],
  operators: [equals, notEquals, isIn, notIn, filled, isNull, absent, changed, above, below],
  sources: [webhook, poll],
  auth, verify, body, read, kinds, distribute, calls: pollCalls, pages,
  signals: [bot, failed, unanswered],
};
