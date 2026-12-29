// What a mandate lets a bot do alone, in words, for the yes to it.
import type { Mandate } from "../../shared/mandate.ts";
import type { ServerLineKey } from "../server-lines.ts";

const CLASSES: readonly [Mandate["classes"][number], ServerLineKey][] = [
  ["send-pay", "server.messengers.mandate.pay"], ["write", "server.messengers.mandate.write"],
  ["delete", "server.messengers.mandate.delete"], ["grant-access", "server.messengers.mandate.grant-access"],
];

export function mandateWords(mandate: Mandate, say: (key: ServerLineKey, params?: Record<string, string | number>) => string): string {
  const may = [...CLASSES.filter(([cls]) => mandate.classes.includes(cls)).map(([, key]) => say(key)), ...(mandate.native === "free" ? [say("server.messengers.mandate.native")] : []),
    ...(mandate.publicPages?.length ? [say("server.messengers.mandate.pages")] : []), ...(mandate.mayAsk?.length ? [say("server.messengers.mandate.ask", { count: mandate.mayAsk.length })] : []),
    ...(mandate.overrides?.length ? [say("server.messengers.mandate.tools", { count: mandate.overrides.length })] : [])];
  return may.join(", ") || say("server.messengers.mandate.nothing");
}
