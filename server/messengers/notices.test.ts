import { expect, it } from "vitest";

import { createNotices } from "./notices.ts";
import type { OutItem } from "./outbox.ts";

it("sends a person to the web for what went wrong, and never someone outside, who has none", () => {
  const out: OutItem[] = [], notices = createNotices({ enqueue: (item) => { out.push(item); return "id"; }, personIn: (conversation) => (conversation === "ana" ? "ana" : null), language: () => "en" });
  for (const how of ["failed", "waits", "stopped", "noFiles"] as const) for (const conversation of ["ana", "contact"]) notices.work(conversation, "bot", how);
  const said = (conversation: string) => out.filter((item) => item.conversation === conversation).map(({ text }) => text).join("\n");
  expect(said("ana")).toMatch(/on the web/);
  expect(said("contact")).not.toMatch(/on the web/);
  expect(said("contact")).toMatch(/could not finish/);
  // Only someone linked says "stop" to work under way, and has to be told how to ask for no more messages.
  expect([said("ana").includes("send STOP"), said("contact").includes("STOP")]).toEqual([true, false]);
  expect(out.filter((item) => item.conversation === "contact").every((item) => !("person" in item))).toBe(true);
});
