import { z } from "zod";

import type { SourceEntry } from "../contract.ts";
import { CURSOR_AS } from "../../poll-since.ts";
import { fieldName, oneOf, slotName, valuePath } from "../schema.ts";

export const poll: SourceEntry = {
  name: "poll", since: "0.2.0", connector: "poll", asks: true,
  options: (lists) => ({
    poll: z.strictObject({
      everyMinutes: z.number().int().min(5).max(10_080), as: slotName, call: oneOf(lists, "calls"),
      items: valuePath, cursor: valuePath.optional(), cursorAs: z.enum(CURSOR_AS).optional(), compare: z.array(fieldName).min(1).max(20), key: z.array(fieldName).min(1).max(5).optional(),
    }),
  }),
  form: [
    { name: "poll.everyMinutes", control: "number" }, { name: "poll.as", control: "slot" }, { name: "poll.call", control: "entry", list: "calls" },
    { name: "poll.items", control: "path" }, { name: "poll.cursor", control: "path", optional: true }, { name: "poll.cursorAs", control: "choice", choices: CURSOR_AS, optional: true }, { name: "poll.compare", control: "fields" }, { name: "poll.key", control: "fields", optional: true },
  ],
  approval: { "poll.everyMinutes": "free", "poll.as": "connect", "poll.call": "connect", "poll.items": "guard", "poll.cursor": "free", "poll.cursorAs": "free", "poll.compare": "free", "poll.key": "free" },
  guide: { line: "The channel asks the system every few minutes.", detail: "Makes `call` as the bot in the slot `as`, takes the list at `items` and makes an event of each item whose `compare` fields changed. `key` names the fields that tell items apart: the subject's key when left out, or the event id in a flow without subjects. The first reading makes no event, and neither does the first one after the call, `compare` or `key` changes. A round reads at most 500 items, 1 MB and 30 seconds, all pages together. `cursor` is the path, in each item, of what \"@cursor\" sends back: the newest value read. When it is a time, say so in `cursorAs` (date, epoch-seconds or epoch-ms): the first call then sends the present hour, and each one goes back five minutes, for a change the system writes late." },
  examples: { valid: { poll: { everyMinutes: 5, as: "reader", call: { kind: "script", code: "return [];" }, items: "data", compare: ["status"] } }, invalid: { poll: { everyMinutes: 1, as: "reader", call: { kind: "script", code: "return [];" }, items: "data", compare: ["status"] } } },
};
