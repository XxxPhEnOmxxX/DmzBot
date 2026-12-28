// @vitest-environment happy-dom
import { createElement as h, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { createDrafts, type Drafts } from "@/lib/studio/config/drafts";
import { useBotField } from "./use-bot-field";

let container: HTMLDivElement, root: Root, drafts: Drafts, saved: Record<string, unknown>, writes: unknown[], refuse: string | null, waiting: (() => void) | null;

function Fields() {
  const { save, saving, below } = useBotField("led", drafts), [answer, setAnswer] = useState("");
  const typed = () => drafts.get("bot:led", "folders/cwd")?.text || null;
  return h("div", { "data-saving": saving("cwd") },
    h("button", { onClick: () => void save({ cwd: typed() }, { at: "cwd", said: "Folder changed", draft: "folders/cwd" }).then((ok) => setAnswer(String(ok))) }, "Save"),
    h("button", { onClick: () => void save({ composio: false }, { at: "apps", said: "Apps off", absent: { composio: true } }) }, "Apps"),
    h("section", null, below("cwd")), h("aside", null, below("apps")), h("output", null, answer));
}
const settle = async () => { for (let round = 0; round < 3; round++) { for (let turn = 0; turn < 40; turn++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(0); flushSync(() => {}); } };
const press = async (name: string) => { flushSync(() => [...container.querySelectorAll("button")].find((one) => one.textContent === name)!.click()); await settle(); };
const said = (where: string) => container.querySelector(where)!.textContent;

beforeEach(async () => {
  vi.useFakeTimers();
  setLocale("en");
  drafts = createDrafts(); saved = { id: "led", cwd: "/old" }; writes = []; refuse = null; waiting = null;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path.startsWith("/api/bots?")) return reply(200, { bots: [{ id: "other", cwd: "/x" }, saved] });
    if (path !== "/api/bots/led") return reply(200, {});
    const body = JSON.parse(String(init!.body)) as Record<string, unknown>;
    writes.push(body);
    if (waiting) await new Promise<void>((go) => { waiting = go; });
    if (refuse) return reply(400, { error: refuse });
    saved = Object.fromEntries(Object.entries({ ...saved, ...body }).filter(([, value]) => value !== null));
    return reply(200, { bot: saved });
  }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  flushSync(() => root.render(h(Fields)));
  await settle();
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("holds at once, says so at the field, and undoes back to what the server had", async () => {
  drafts.set("bot:led", "folders/cwd", { text: "/new" });
  await press("Save");
  expect(writes).toEqual([{ cwd: "/new" }]);
  expect(said("section")).toContain("Folder changed");
  expect(said("aside")).toBe("");
  expect(said("output")).toBe("true");
  expect(drafts.any()).toBe(false);
  await press("Undo");
  expect(saved.cwd).toBe("/old");
  expect(said("section")).toBe("Undone");
});

it("puts back a field the bot did not have, by its resting value or by none", async () => {
  delete saved.cwd;
  drafts.set("bot:led", "folders/cwd", { text: "/new" });
  await press("Save");
  await press("Undo");
  await press("Apps");
  flushSync(() => container.querySelector<HTMLButtonElement>("aside button")!.click());
  await settle();
  expect(writes).toEqual([{ cwd: "/new" }, { cwd: null }, { composio: false }, { composio: true }]);
});

it("keeps what was typed when the server refuses it, and says why until the next try", async () => {
  drafts.set("bot:led", "folders/cwd", { text: "nowhere" });
  refuse = "That folder does not exist";
  await press("Save");
  expect(container.querySelector("section [role=alert]")!.textContent).toContain("That folder does not exist");
  expect(said("output")).toBe("false");
  expect(drafts.get("bot:led", "folders/cwd")?.text).toBe("nowhere");
  await vi.advanceTimersByTimeAsync(20_000);
  await settle();
  expect(said("section")).toContain("That folder does not exist");
});

it("keeps what was typed while it was being saved, and takes one save at a time", async () => {
  drafts.set("bot:led", "folders/cwd", { text: "/new" });
  waiting = () => {};
  await press("Save");
  expect(container.firstElementChild!.getAttribute("data-saving")).toBe("true");
  drafts.set("bot:led", "folders/cwd", { text: "/newer" });
  await press("Save");
  expect(writes).toHaveLength(1);
  waiting!();
  waiting = null;
  await settle();
  expect(drafts.get("bot:led", "folders/cwd")?.text).toBe("/newer");
});

it("does not undo over someone else's change", async () => {
  drafts.set("bot:led", "folders/cwd", { text: "/new" });
  await press("Save");
  saved = { ...saved, cwd: "/theirs" };
  await press("Undo");
  expect(saved.cwd).toBe("/theirs");
  expect(container.querySelector("section [role=alert]")!.textContent).toContain("Someone changed this after you");
});
