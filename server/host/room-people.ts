// Who has written in a group chat, for its bots. Its own part of the prompt, in the half that may change between turns
// (system-prompt.ts, VOLATILE_SECTIONS): in the fixed half, each new voice would start the room's engine again and make
// the provider read the whole prompt anew.
import { speakerOf, type PersonName } from "../replies.ts";
import type { Message } from "../store.ts";
import type { PromptPart } from "../system-prompt.ts";

/** Nothing for a server with one person, whom the room's line of members already names. */
export function roomPeoplePart(messages: readonly Message[], userName: PersonName): PromptPart {
  const lines = typeof userName === "string" ? [] : messages.filter((line) => line.role === "user" && !line.peerAsk && !line.aside).slice(-200);
  const names = [...new Set(lines.map((line) => speakerOf(userName, line)))];
  return { id: "room-people", label: "Group chat", text: names.length ? `\nPeople who have written in this group chat: ${names.join(", ")}.` : "" };
}
