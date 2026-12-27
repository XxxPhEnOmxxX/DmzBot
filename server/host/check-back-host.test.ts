import { describe, expect, it } from "vitest";

import type { Message } from "../store.ts";
import { personWroteSince } from "./check-back-host.ts";

const store = (...messages: Array<Partial<Message>>) => ({ messagesFor: () => messages as Message[] });
const line = (over: Partial<Message> = {}): Partial<Message> => ({ role: "user", kind: "text", text: "hi", at: 20, ...over });

describe("personWroteSince", () => {
  it("sees a person's line written after that moment", () => {
    expect(personWroteSince(store(line()), "t1", 10)).toBe(true);
    expect(personWroteSince(store(line()), "t1", 20)).toBe(false);
  });

  it("does not take a bot's, a routine's, an app's or the bot API's line for a person's", () => {
    const others: Array<Partial<Message>> = [
      { role: "bot" }, { automated: true }, { peerAsk: { botId: "ada", name: "Ada" } }, { aside: true }, { via: "api" }, { fromApp: "crm" as never },
    ];
    for (const over of others) expect(personWroteSince(store(line(over)), "t1", 10), JSON.stringify(over)).toBe(false);
  });
});
