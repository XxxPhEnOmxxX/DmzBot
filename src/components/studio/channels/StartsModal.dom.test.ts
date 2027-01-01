// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadLocale, setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { StartsModal } from "./StartsModal";
import type { MessengerStartView } from "../../../../shared/messengers";
import { LINE_NOT_OUT } from "../../../../shared/work-lines";

const start = (id: string, more: Partial<MessengerStartView> = {}): MessengerStartView => ({ id, at: Date.UTC(2026, 11, 30, 14, 2), bot: { id: "z", name: "Zelador" }, way: "automation", by: null, to: "contact", fresh: false, state: "sent", until: null, why: null, left: null, ...more });

let root: Root, pages: { starts: MessengerStartView[]; next: string | null }[], read: string[], broken: boolean;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => { await act(async () => root.render(h(StartsModal, { channel: "tg", onClose: () => {} }))); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")!.textContent ?? "";
const rows = () => [...document.querySelectorAll("[data-start]")].map((one) => one.textContent ?? "");
const press = async (name: string) => { await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === name)!.click()); await settle(); };

beforeEach(() => {
  setLocale("en");
  pages = [{ starts: [start("s1")], next: null }]; read = []; broken = false;
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    read.push(path);
    const body = broken ? { error: "no" } : path.includes("after=") ? pages[1]! : pages[0]!;
    return new Response(JSON.stringify(body), { status: broken ? 500 : 200, headers: { "content-type": "application/json" } });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("what bots started on a channel", () => {
  it("says who started, by which way, to what kind of person and what became of it", async () => {
    pages[0]!.starts = [
      start("s1", { way: "order", by: "Marina", fresh: true, state: "waiting", until: Date.UTC(2026, 11, 30, 14, 40) }),
      start("s2"),
      start("s3", { way: "own", to: "user", state: "waiting" }),
      start("s4", { bot: null, state: "failed", why: "asked" }),
      start("s5", { state: "failed", why: "something-new" }),
      start("s6", { state: null, to: null }),
      start("s7", { left: "free" }),
      start("s8", { left: "template" }),
      start("s9", { way: "order", by: null }),
    ];
    await draw();
    expect(read).toEqual(["/api/messengers/tg/starts"]);
    expect(rows()[0]).toContain("Asked by Marina · to someone outside · had never written");
    expect(rows()[0]).toContain("Waiting. Tries again");
    expect(rows()[1]).toContain("By an automation · to someone outside");
    expect(rows()[1]).toContain("Sent");
    expect(rows()[2]).toContain("On its own · to someone who uses the bot");
    expect(rows()[2]).not.toContain("Tries again");
    expect(rows()[3]).toContain("A bot");
    expect(rows()[8]).toContain("At a person's request · to someone outside");
    expect(rows()[3]).toContain("Not sent: they asked to stop");
    expect(rows()[4]).toContain("Not sent: for another reason");
    expect(rows()[5]).toContain("The result is no longer kept");
    expect(rows()[6]).toContain("Sent as written text");
    expect(rows()[7]).toContain("Sent with an approved template");
  });

  it("has its own words for every reason something did not leave", async () => {
    // Those two are of an answer on a line, never of a start (outbox.ts, `Undelivered`).
    const whys = LINE_NOT_OUT.filter((why) => why !== "nowhere" && why !== "not-sent");
    pages[0]!.starts = whys.map((why) => start(why, { state: "failed", why }));
    for (const [locale, other] of [["en", "for another reason"], ["pt-br", "por outro motivo"]] as const) {
      await loadLocale(locale);
      setLocale(locale);
      await draw();
      const said = rows();
      expect(said).toHaveLength(whys.length);
      said.forEach((text, at) => expect(text, `${locale} ${whys[at]}`).not.toMatch(new RegExp(`studio\\.|${other}`)));
      await act(async () => root.unmount());
      root = createRoot(document.body.appendChild(document.createElement("div")));
    }
    setLocale("en");
  });

  it("says there is none, and reads again after a failure", async () => {
    pages[0]!.starts = [];
    broken = true;
    await draw();
    expect(document.querySelector("[data-load-failed]")).not.toBeNull();
    broken = false;
    await press("Try again");
    expect(dialog()).toContain("No bot has started a conversation on this channel.");
  });

  it("reads the next page from where the last one ended", async () => {
    pages = [{ starts: [start("s1")], next: "s1" }, { starts: [start("s2", { bot: { id: "r", name: "Recepção" } })], next: null }];
    await draw();
    await press("Show more");
    expect(read).toEqual(["/api/messengers/tg/starts", "/api/messengers/tg/starts?after=s1"]);
    expect(rows()).toHaveLength(2);
    expect(dialog()).not.toContain("Show more");
  });
});
