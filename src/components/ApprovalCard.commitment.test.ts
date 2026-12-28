// What a person said they would do, noted for them: one line with Undo (2026-12-27-81, P12).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { ApprovalCard, appliedDetails } from "./ApprovalCard";

const message = (card: Partial<NonNullable<Message["card"]>> = {}, due: string | undefined = "2027-01-22"): Message => ({
  id: "m1", at: 1, role: "bot", kind: "options",
  card: { title: "Noted", subtitle: "", options: [], answered: "allow", autoApplied: true, requestId: "r1", commitment: { demand: "d1", what: "Send the sheet", quote: "I will send it", ...(due ? { due } : {}) }, ...card },
});
const render = (one: Message) => renderToStaticMarkup(createElement(ApprovalCard, { bot: { name: "Kiwi" }, message: one, threadId: "t1" }));
afterEach(() => { setLocale("en"); });

it("says what is theirs and by when, with Undo", () => {
  const markup = render(message());
  expect(markup).toContain("Noted for you to do by Fri, Jan 22: Send the sheet");
  expect(markup).toContain(">Undo<");
  expect(render(message({}, ""))).toContain("Noted for you to do: Send the sheet");
  setLocale("pt-br");
  expect(render(message())).toMatch(/Anotado para você, até .*22.*: Send the sheet/);
});
it("offers no Undo once undone, and shows their own words in the details", () => {
  const undone = message({ undone: true });
  expect(render(undone)).not.toContain(">Undo<");
  expect(render(undone)).toContain("Undone");
  expect(appliedDetails(undone.card!, "Kiwi")).toBe("“I will send it”");
});
