// @vitest-environment happy-dom
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { WriteOutside, writeOutsideDraft, writeOutsideOf, type OutsideDraft } from "./WriteOutside";

type Sources = ("event" | "tool")[];
const BOTH: Sources = ["event", "tool"];
const filled = { to: "Patients", reason: "They booked", source: { kind: "event" as const, field: "phone" }, perDay: 20 };
const app = { ...filled, source: { kind: "tool" as const, server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } };

let last: OutsideDraft;
function draw(draft: OutsideDraft, sources: Sources) {
  const host = document.body.appendChild(document.createElement("div"));
  function Held() {
    const [now, set] = useState(draft);
    last = now;
    return createElement(WriteOutside, { draft: now, sources, onDraft: set });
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

describe("where the number comes from", () => {
  it("asks which one where both serve, and saves a connected app's tool", () => {
    draw({ ...writeOutsideDraft(filled), from: "event" }, BOTH);
    expect([labelled(EVENT)!.checked, labelled(APP)!.checked, Boolean(labelled(FIELD)), Boolean(labelled("Tool name"))]).toEqual([true, false, true, false]);
    flushSync(() => labelled(APP)!.click());
    expect(labelled(FIELD)).toBeUndefined();
    expect(writeOutsideOf(last, BOTH)).toBeNull();
    type("Tool name", " GOOGLESHEETS_BATCH_GET ");
    expect(writeOutsideOf(last, BOTH)).toEqual(app);
  });

  it("asks only for the tool where no event starts it, without a choice to make", () => {
    const host = draw({ ...writeOutsideDraft(undefined), on: true }, ["tool"]);
    expect(host.textContent).not.toContain("Where the number comes from");
    expect([Boolean(labelled(FIELD)), Boolean(labelled("Tool name"))]).toEqual([false, true]);
    expect(writeOutsideOf({ ...writeOutsideDraft(filled), from: "event" }, ["tool"])).toBeNull();
  });

  it("opens a saved app source as it was saved", () => {
    draw(writeOutsideDraft(app), BOTH);
    expect([labelled(APP)!.checked, labelled("Tool name")!.value]).toEqual([true, "GOOGLESHEETS_BATCH_GET"]);
  });
});

describe("the country of numbers without a code", () => {
  it("is kept, is left out when blank, and takes no code that does not exist", () => {
    draw(writeOutsideDraft({ ...filled, defaultCountry: "55" }), BOTH);
    expect(labelled(COUNTRY)!.value).toBe("55");
    expect(document.body.textContent).toContain("Just the country code, for example 55.");
    expect(writeOutsideOf(last, BOTH)).toEqual({ ...filled, defaultCountry: "55" });
    type(COUNTRY, "");
    expect(writeOutsideOf(last, BOTH)).toEqual(filled);
    for (const wrong of ["+55", "0", "999", "Brazil"]) {
      type(COUNTRY, wrong);
      expect(writeOutsideOf(last, BOTH), wrong).toBeNull();
    }
  });

  it("is asked with an app source too", () => {
    draw(writeOutsideDraft(app), ["tool"]);
    type(COUNTRY, "351");
    expect(writeOutsideOf(last, ["tool"])).toEqual({ ...app, defaultCountry: "351" });
  });
});
