// @vitest-environment happy-dom
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { WriteOutside, writeOutsideDraft, writeOutsideOf, type OutsideDraft, type SourceApp } from "./WriteOutside";
import { writesNoMore } from "../../../shared/mandate";

type Sources = ("event" | "tool")[];
const BOTH: Sources = ["event", "tool"];
const filled = { to: "Patients", reason: "They booked", source: { kind: "event" as const, field: "phone" }, perDay: 20 };
const app = { ...filled, source: { kind: "tool" as const, server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } };

const APPS: SourceApp[] = [
  { app: "Google Sheets", tools: [{ slug: "GOOGLESHEETS_BATCH_GET", name: "Read rows" }, { slug: "GOOGLESHEETS_LOOKUP", name: "Find a row" }] },
  { app: "Google Calendar", tools: [{ slug: "GOOGLECALENDAR_EVENTS_LIST", name: "List events" }] },
];
let last: OutsideDraft;
function draw(draft: OutsideDraft, sources: Sources, apps: SourceApp[] = APPS, failed = false, onRetry = () => {}, declares = false) {
  const host = document.body.appendChild(document.createElement("div"));
  function Held() {
    const [now, set] = useState(draft);
    last = now;
    return createElement(WriteOutside, { draft: now, sources, apps, failed, declares, onDraft: set, onRetry });
  }
  flushSync(() => createRoot(host).render(createElement(Held)));
  return host;
}
const labelled = (label: string) => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find((one) => one.labels?.[0]?.textContent === label);
const type = (label: string, value: string) => flushSync(() => {
  const input = labelled(label)!;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const EVENT = "A field of the incoming event", APP = "A lookup in a connected app", COUNTRY = "Country of numbers without a code";
const FIELD = "Event field with the phone number";

afterEach(() => { document.body.innerHTML = ""; });

const combo = () => document.querySelector<HTMLInputElement>('[role="combobox"]')!;
const options = () => [...document.querySelectorAll('[role="option"]')].map((one) => one.textContent);
const groups = () => [...document.querySelectorAll('[role="group"]')].map((one) => one.getAttribute("aria-label"));
const open = () => flushSync(() => combo().focus());
const search = (text: string) => flushSync(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(combo(), text);
  combo().dispatchEvent(new Event("input", { bubbles: true }));
});
const key = (name: string) => flushSync(() => { combo().dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); });

describe("what the screen may save with the source out of the list", () => {
  it("takes declaring that the people agreed as writing more, and taking the declaration away as not", () => {
    const declared = { ...app, agreed: true as const };
    expect([writesNoMore(declared, app), writesNoMore(app, declared), writesNoMore(declared, declared)]).toEqual([false, true, true]);
    expect(writeOutsideOf(writeOutsideDraft(declared), BOTH, [], declared)).toEqual(declared);
  });
});

describe("where the number comes from", () => {
  it("asks which one where both serve, and saves the slug of the tool chosen by its name", () => {
    draw({ ...writeOutsideDraft(filled), from: "event" }, BOTH);
    expect([(labelled(EVENT) as HTMLInputElement).checked, (labelled(APP) as HTMLInputElement).checked, Boolean(labelled(FIELD)), Boolean(combo())]).toEqual([true, false, true, false]);
    flushSync(() => labelled(APP)!.click());
    expect(labelled(FIELD)).toBeUndefined();
    expect(writeOutsideOf(last, BOTH, APPS)).toBeNull();
    open();
    expect(groups()).toEqual(["Google Sheets", "Google Calendar"]);
    expect(options()).toEqual(["Read rows", "Find a row", "List events"]);
    search("calen");
    expect(options()).toEqual(["List events"]);
    search("rows");
    key("Enter");
    expect([combo().value, options()]).toEqual(["Read rows · Google Sheets", []]);
    expect(writeOutsideOf(last, BOTH, APPS)).toEqual(app);
    expect(document.body.textContent).toContain("The automation only writes to a number this tool returned in this run.");
  });

  it("says when nothing matches, and walks the list with the arrows", () => {
    draw({ ...writeOutsideDraft(filled), from: "tool" }, BOTH);
    open();
    search("zzz");
    expect(document.body.textContent).toContain("No tool found.");
    search("");
    key("ArrowDown");
    key("Enter");
    expect(last.tool).toBe("GOOGLESHEETS_LOOKUP");
  });

  it("asks only for the tool where no event starts it, without a choice to make", () => {
    const host = draw({ ...writeOutsideDraft(undefined), on: true }, ["tool"]);
    expect(host.textContent).toContain("Where the number comes from");
    expect(host.textContent).toContain("A lookup in a connected app");
    expect(host.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect([Boolean(labelled(FIELD)), Boolean(combo())]).toEqual([false, true]);
    expect(writeOutsideOf({ ...writeOutsideDraft(filled), from: "event" }, ["tool"], APPS)).toBeNull();
  });

  it("offers no app where the bot has none, and says what to do", () => {
    const host = draw(writeOutsideDraft(filled), BOTH, []);
    expect(labelled(APP)!.disabled).toBe(true);
    expect(labelled(APP)!.closest("label")!.className).toContain("opacity-50");
    expect(host.textContent).toContain("No app connected to this bot has a lookup tool.");
    document.body.innerHTML = "";
    const routine = draw({ ...writeOutsideDraft(undefined), on: true }, ["tool"], []);
    expect([Boolean(combo()), routine.textContent!.includes("No app connected to this bot has a lookup tool.")]).toEqual([false, true]);
  });

  it("says the tools could not be loaded, and keeps the saved one in sight", () => {
    const host = draw(writeOutsideDraft(app), BOTH, [], true);
    expect([combo().value, host.textContent!.includes("Couldn't load the tools right now.")]).toEqual(["GOOGLESHEETS_BATCH_GET", true]);
    expect([host.textContent!.includes("No app connected"), host.textContent!.includes("no longer available"), host.textContent!.includes("right now. Try again.")]).toEqual([false, false, false]);
  });

  it("tries the tools again where they could not be loaded", () => {
    let tries = 0;
    const host = draw(writeOutsideDraft(filled), BOTH, [], true, () => { tries += 1; });
    flushSync(() => [...host.querySelectorAll("button")].find((one) => one.textContent === "Try again")!.click());
    expect(tries).toBe(1);
  });

  it("saves no tool while the box holds a search that chose none, and Escape gives the chosen one back", () => {
    draw(writeOutsideDraft(app), BOTH);
    open();
    search("proc");
    expect(writeOutsideOf(last, BOTH, APPS)).toBeNull();
    key("Escape");
    expect([combo().value, last.tool]).toEqual(["Read rows · Google Sheets", "GOOGLESHEETS_BATCH_GET"]);
    open();
    search("proc");
    flushSync(() => combo().blur());
    expect([combo().value, last.tool, writeOutsideOf(last, BOTH, APPS)]).toEqual(["", "", null]);
  });

  it("opens a saved app source by its name, and takes no tool that is no longer offered", () => {
    draw(writeOutsideDraft(app), BOTH);
    expect([(labelled(APP) as HTMLInputElement).checked, combo().value]).toEqual([true, "Read rows · Google Sheets"]);
    document.body.innerHTML = "";
    const host = draw(writeOutsideDraft(app), BOTH, APPS.slice(1));
    expect([combo().value, host.textContent!.includes("This tool is no longer available to this bot. Choose another one.")]).toEqual(["GOOGLESHEETS_BATCH_GET", true]);
    expect(writeOutsideOf(last, BOTH, APPS.slice(1))).toBeNull();
  });
});

describe("the country of numbers without a code", () => {
  it("is kept, is left out when blank, and takes no code that does not exist", () => {
    draw(writeOutsideDraft({ ...filled, defaultCountry: "55" }), BOTH);
    expect(labelled(COUNTRY)!.value).toBe("55");
    expect(document.body.textContent).toContain("Just the country code, for example 55.");
    expect(writeOutsideOf(last, BOTH, APPS)).toEqual({ ...filled, defaultCountry: "55" });
    type(COUNTRY, "");
    expect(writeOutsideOf(last, BOTH, APPS)).toEqual(filled);
    for (const wrong of ["+55", "0", "999", "Brazil"]) {
      type(COUNTRY, wrong);
      expect(writeOutsideOf(last, BOTH, APPS), wrong).toBeNull();
    }
  });

  it("is asked with an app source too", () => {
    draw(writeOutsideDraft(app), ["tool"]);
    type(COUNTRY, "351");
    expect(writeOutsideOf(last, ["tool"], APPS)).toEqual({ ...app, defaultCountry: "351" });
  });
});

const DECLARE = "I declare that the people this automation writes to agreed to receive messages from the company.";

describe("the declaration a channel of approved templates asks for", () => {
  const box = () => [...document.querySelectorAll("label")].find((one) => one.textContent?.startsWith(DECLARE))?.querySelector("input");
  const declared = { ...filled, agreed: true as const };
  const ask = (had: Parameters<typeof writeOutsideDraft>[0], declares: boolean) => draw(writeOutsideDraft(had), BOTH, APPS, false, undefined, declares);

  it("is asked only where the server says so, and nothing is saved without it", () => {
    ask(filled, false);
    expect(box()).toBeUndefined();
    document.body.innerHTML = "";
    const host = ask(filled, true);
    expect(box()!.checked).toBe(false);
    expect(host.textContent).toContain("The declaration is recorded in your name.");
    expect(writeOutsideOf(last, BOTH, APPS, undefined, true)).toBeNull();
    flushSync(() => box()!.click());
    expect(writeOutsideOf(last, BOTH, APPS, undefined, true)).toEqual(declared);
  });

  it("is unticked by another to, why or source, and not by the people a day or the country", () => {
    ask(declared, true);
    expect(box()!.checked).toBe(true);
    type("People a day", "5");
    type(COUNTRY, "55");
    expect(box()!.checked).toBe(true);
    const changes = [
      () => type("Who it writes to", "Everyone"), () => type("Why they expect the message", "Another"), () => type(FIELD, "other"),
      () => flushSync(() => labelled(APP)!.click()), () => { open(); key("ArrowDown"); key("Enter"); },
    ];
    for (const [index, change] of changes.entries()) {
      if (!box()!.checked) flushSync(() => box()!.click());
      change();
      expect(box()!.checked, String(index)).toBe(false);
    }
  });

  it("is sent back as saved where it is not asked", () => {
    ask(declared, false);
    expect(writeOutsideOf(last, BOTH, APPS)).toEqual(declared);
  });
});
