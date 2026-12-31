import { describe, expect, it } from "vitest";

import { surfaceLabel,
  browserIsThePlace,
  chosenPin,
  cloudPlaceRefusal,
  computerSelectionPrompt,
  computerSkippedNote,
  computerToolsRefusal,
  effectivePlace, isOffPlace,
  handoffUsesOwnCloud,
  isHandedWork,
  namesHostPath,
  openBrowserBeside,
  ownCloudStateWithin,
  parseSurface,
  pinSource,
  placeUnavailable,
  resolveSurface,
  surfaceOfComputerKind,
  surfacePrompt,
  ownFilesSentence,
} from "./surface.ts";

describe("browserIsThePlace", () => {
  it("is true only where the conversation works on the built-in browser", () => {
    expect(browserIsThePlace(resolveSurface({ destination: "browser", browserOn: true }))).toBe(true);
    expect(browserIsThePlace(resolveSurface({ destination: undefined, pinnedSurface: "browser", browserOn: true }))).toBe(true);
    expect(browserIsThePlace(resolveSurface({ destination: undefined, browserOn: true }))).toBe(false);
    expect(browserIsThePlace(resolveSurface({ destination: "browser", browserOn: false }))).toBe(false);
    expect(browserIsThePlace(resolveSurface({ destination: "cloud", browserOn: true }))).toBe(false);
    expect(browserIsThePlace(resolveSurface({ destination: "off", browserOn: true }))).toBe(false);
  });
});

describe("isHandedWork", () => {
  it("counts only work another bot handed over: not a person's own resumed root, not a consult", () => {
    expect(isHandedWork({ parentId: "root-1", mode: "work" })).toBe(true);
    expect(isHandedWork({ mode: "work" })).toBe(false);
    expect(isHandedWork({ parentId: "root-1", mode: "consult" })).toBe(false);
    expect(isHandedWork(undefined)).toBe(false);
  });
});

describe("ownCloudStateWithin", () => {
  it("answers with the cloud computer's state, and marks a failed or slow lookup as unavailable", async () => {
    await expect(ownCloudStateWithin(Promise.resolve({ box: { state: "stopped" } }))).resolves.toEqual({ state: "stopped", unavailable: false });
    await expect(ownCloudStateWithin(Promise.resolve({ box: null }))).resolves.toEqual({ state: undefined, unavailable: false });
    await expect(ownCloudStateWithin(Promise.reject(new Error("Boat is down")))).resolves.toEqual({ state: undefined, unavailable: true });
    const started = Date.now();
    await expect(ownCloudStateWithin(new Promise(() => {}), 20)).resolves.toEqual({ state: undefined, unavailable: true });
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("handoffUsesOwnCloud", () => {
  const auto = resolveSurface({ destination: undefined, browserOn: true });
  it("runs handed-off work on Auto on the receiving bot's own cloud computer, awake or asleep", () => {
    expect(handoffUsesOwnCloud({ plan: auto, handoffWork: true, ownCloudState: "running" })).toBe(true);
    expect(handoffUsesOwnCloud({ plan: auto, handoffWork: true, ownCloudState: "archived" })).toBe(true);
  });
  it("never creates one, and leaves a person's own turns and consults alone", () => {
    expect(handoffUsesOwnCloud({ plan: auto, handoffWork: true, ownCloudState: null })).toBe(false);
    expect(handoffUsesOwnCloud({ plan: auto, handoffWork: true, ownCloudState: undefined })).toBe(false);
    expect(handoffUsesOwnCloud({ plan: auto, handoffWork: false, ownCloudState: "running" })).toBe(false);
  });
  it("keeps Works on and a pin as they are", () => {
    for (const plan of [
      resolveSurface({ destination: "browser", browserOn: true }),
      resolveSurface({ destination: "local", browserOn: true }),
      resolveSurface({ destination: "off", browserOn: true }),
      resolveSurface({ destination: undefined, pinnedSurface: "browser", browserOn: true }),
      resolveSurface({ destination: undefined, pinnedSurface: "vm", browserOn: true }),
    ]) expect(handoffUsesOwnCloud({ plan, handoffWork: true, ownCloudState: "running" })).toBe(false);
  });
});

describe("openBrowserBeside", () => {
  it("leaves out a browser that fails beside a computer, so the turn goes on with the computer", async () => {
    const skipped: unknown[] = [];
    const failing = () => Promise.reject(new Error("Could not safely prepare saved browser logins."));
    for (const computer of ["cloud", "vm", "local"] as const) {
      await expect(openBrowserBeside(failing, computer, (error) => skipped.push(error))).resolves.toBeNull();
    }
    expect(skipped).toHaveLength(3);
  });

  it("keeps the failure where the browser is the only place, and opens it as usual otherwise", async () => {
    const skipped: unknown[] = [];
    await expect(openBrowserBeside(() => Promise.reject(new Error("no browser")), null, (error) => skipped.push(error))).rejects.toThrow("no browser");
    await expect(openBrowserBeside(() => Promise.resolve({ session: "s" }), "cloud", (error) => skipped.push(error))).resolves.toEqual({ session: "s" });
    await expect(openBrowserBeside(() => Promise.resolve(null), null, (error) => skipped.push(error))).resolves.toBeNull();
    expect(skipped).toEqual([]);
  });
});

describe("pinSource", () => {
  it("counts a turn's own pin to the place Works on names as Works on, so This computer is not asked for again", () => {
    expect(pinSource("local", { surfaceSource: "auto" }, "local")).toBe("works-on");
    expect(pinSource("local", { surfaceSource: "auto" }, undefined)).toBe("auto-pin");
    expect(pinSource("local", { surfaceSource: "auto" }, "vm")).toBe("auto-pin");
    expect(pinSource("local", { surfaceSource: "user" }, "local")).toBe("pin");
    expect(pinSource("local", {}, undefined)).toBe("pin");
    expect(pinSource("local", undefined, "cloud")).toBe("pin");
  });
});

describe("chosenPin", () => {
  // The browser's tools are loaded up front where the browser is the chosen place: decided on that alone, the turn that
  // pinned the browser on its own hands the next turn the browser exactly as it was handed itself.
  const preloads = (destination: "browser" | undefined, task?: { surface?: "browser" | "local"; surfaceSource?: "user" | "auto" }) =>
    browserIsThePlace(resolveSurface({ destination, pinnedSurface: chosenPin(task), browserOn: true }));

  it("leaves out a pin a turn made on its own, and keeps the person's", () => {
    expect(chosenPin(undefined)).toBeUndefined();
    expect(chosenPin({ surface: "browser", surfaceSource: "auto" })).toBeNull();
    expect(chosenPin({ surface: "browser", surfaceSource: "user" })).toBe("browser");
    expect(chosenPin({ surface: "local" })).toBe("local");
  });

  it("hands an Auto conversation's browser the same way before and after a turn pinned it", () => {
    expect(preloads(undefined)).toBe(false);
    expect(preloads(undefined, { surface: "browser", surfaceSource: "auto" })).toBe(false);
    expect(preloads("browser")).toBe(true);
    expect(preloads("browser", { surface: "browser", surfaceSource: "auto" })).toBe(true);
    expect(preloads(undefined, { surface: "browser", surfaceSource: "user" })).toBe(true);
  });
});

describe("resolveSurface", () => {
  it("browser destination mounts only the built-in browser", () => {
    expect(resolveSurface({ destination: "browser", browserOn: true })).toEqual({
      computer: "off",
      browser: true,
      pinned: null,
      note: "",
    });
  });

  it("browser destination with the browser switched off mounts nothing and says so", () => {
    const plan = resolveSurface({ destination: "browser", browserOn: false });
    expect(plan.computer).toBe("off");
    expect(plan.browser).toBe(false);
    expect(plan.note).toMatch(/switched off in App Settings/);
    expect(plan.note).toMatch(/no browser and no computer/);
  });

  it("a computer destination mounts the built-in browser beside it, so one task can use both", () => {
    expect(resolveSurface({ destination: "cloud", browserOn: true })).toEqual({ computer: "cloud", browser: true, pinned: null, note: "" });
    expect(resolveSurface({ destination: "cloud", browserOn: false })).toMatchObject({ computer: "cloud", browser: false });
  });

  it("a pinned computer keeps the built-in browser beside it, in a person's thread and a bot's", () => {
    expect(resolveSurface({ destination: undefined, pinnedSurface: "cloud", browserOn: true })).toEqual({ computer: "cloud", browser: true, pinned: "cloud", note: "" });
    expect(resolveSurface({ destination: "browser", pinnedSurface: "cloud", browserOn: true })).toMatchObject({ computer: "cloud", browser: true });
    expect(resolveSurface({ destination: undefined, pinnedSurface: "cloud", browserOn: false })).toMatchObject({ computer: "cloud", browser: false });
  });

  it("a thread a bot opened is marked, and gets the same places as a person's", () => {
    expect(resolveSurface({ destination: "cloud", browserOn: true, botOpened: true })).toEqual({ computer: "cloud", browser: true, pinned: null, note: "", botOpened: true });
    expect(resolveSurface({ destination: "cloud", browserOn: false, botOpened: true })).toMatchObject({ computer: "cloud", browser: false });
    expect(resolveSurface({ destination: undefined, pinnedSurface: "cloud", browserOn: true, botOpened: true })).toMatchObject({ computer: "cloud", browser: true, pinned: "cloud" });
    expect(resolveSurface({ destination: undefined, browserOn: true, botOpened: true })).toMatchObject({ computer: undefined, browser: true, botOpened: true });
    expect(resolveSurface({ destination: "off", browserOn: true, botOpened: true })).toMatchObject({ computer: "off", browser: false });
  });

  it("Off mounts no computer and no browser, and says which setting did it", () => {
    const plan = resolveSurface({ destination: "off", browserOn: true });
    expect(plan).toMatchObject({ computer: "off", browser: false, pinned: null });
    expect(plan.note).toMatch(/"Works on" setting is Off/);
    expect(plan.note).toMatch(/no computer and no built-in browser/);
    expect(resolveSurface({ destination: "off", browserOn: false })).toEqual(plan);
    expect(surfacePrompt({ computer: null, browser: false }, { note: plan.note })).toBe(plan.note);
  });

  it("a Problems to look at turn that lost its computer is told why and that it has none", () => {
    const note = computerSkippedNote("The team's cloud computer is missing; explicitly create or retry it from the Studio.");
    expect(note).toMatch(/^ This turn answers a Team incidents report and your computer could not be prepared for it \(The team's cloud computer is missing; explicitly create or retry it from the Studio\), so no computer is mounted/);
    expect(note).toMatch(/never claim to have checked that computer yourself\.$/);
    expect(surfacePrompt({ computer: null, browser: false }, { note })).toBe(note);
    const withBrowser = surfacePrompt({ computer: null, browser: true }, { note });
    expect(withBrowser).toMatch(/^ Everything you do on screen happens in the built-in browser tab/);
    expect(withBrowser.endsWith(note)).toBe(true);
  });

  it("Off is the one setting a conversation pin cannot override", () => {
    expect(resolveSurface({ destination: "off", pinnedSurface: "browser", browserOn: true }))
      .toMatchObject({ computer: "off", browser: false, pinned: null });
    expect(resolveSurface({ destination: "off", pinnedSurface: "cloud", browserOn: true }))
      .toMatchObject({ computer: "off", browser: false, pinned: null });
  });

  it("a conversation pin wins over the bot's default, whatever that default is", () => {
    expect(resolveSurface({ destination: "cloud", pinnedSurface: "browser", browserOn: true }))
      .toEqual({ computer: "off", browser: true, pinned: "browser", note: "" });
    for (const destination of ["browser", undefined] as const) {
      expect(resolveSurface({ destination, pinnedSurface: "cloud", browserOn: true }))
        .toEqual({ computer: "cloud", browser: true, pinned: "cloud", note: "" });
    }
  });

  it("keeps an unavailable browser pin instead of silently moving to another computer", () => {
    for (const destination of [undefined, "cloud", "browser"] as const) {
      expect(resolveSurface({ destination, pinnedSurface: "browser", browserOn: false }))
        .toMatchObject({ computer: "off", browser: false, pinned: "browser",
          note: expect.stringMatching(/No computer is mounted instead/) });
    }
  });

  it("Auto without a pin leaves the computer to the dispatch and keeps the browser as its fallback", () => {
    expect(resolveSurface({ destination: undefined, browserOn: true })).toEqual({
      computer: undefined,
      browser: true,
      pinned: null,
      note: "",
    });
    expect(resolveSurface({ destination: undefined, browserOn: false })).toMatchObject({ computer: undefined, browser: false });
  });
});

describe("surfacePrompt", () => {
  it("names both surfaces and splits the work when both are mounted", () => {
    const text = surfacePrompt({ computer: "cloud", browser: true });
    expect(text).toMatch(/Two surfaces are mounted/);
    expect(text).toMatch(/Web tasks → the built-in browser/);
    expect(text).toMatch(/Desktop apps, files and shell → the cloud computer tools/);
    expect(text).not.toMatch(/Pick one surface for a task and stay on it/);
    expect(text).toContain("one task can use each for its own part (for example a website in the built-in browser and a desktop app or file on the computer) without asking anyone to switch");
    expect(text).toContain("keep any one website on one surface for the whole task");
    expect(text).toMatch(/say which surface — the Browser tab or the cloud computer/);
    expect(surfacePrompt({ computer: "cloud", browser: false })).not.toContain("one task can use each for its own part");
  });

  it("starts a new task on the computer where the bot already saw its site signed in, without a check that would start it", () => {
    for (const computer of ["cloud"] as const) {
      const text = surfacePrompt({ computer, browser: true });
      const label = "the cloud computer";
      expect(text).toContain(`The built-in browser and ${label} may not share sign-ins.`);
      expect(text).toContain(`When you pick the surface for a new task and the user did not name a place, if you already saw its site signed in on ${label} with the account it needs, pick ${label} instead of the Browser tab, unless the task needs something already in the Browser tab, such as a cart; if the site turns out signed out on ${label}, use the Browser tab when it is signed in there.`);
      expect(text).not.toMatch(/check whether the site is already signed in/);
    }
    expect(surfacePrompt({ computer: "cloud", browser: false })).not.toContain("share sign-ins");
    expect(surfacePrompt({ computer: null, browser: true })).not.toContain("share sign-ins");
  });

  it("names only the computer when it is the only surface", () => {
    const text = surfacePrompt({ computer: "cloud", browser: false });
    expect(text).toMatch(/happens on the cloud computer, web pages included/);
    expect(text).toMatch(/no separate built-in browser/);
    expect(text).toMatch(/say in one short sentence where you are working/);
    expect(text).not.toMatch(/Two surfaces/);
  });

  it("names only the browser tab when it is the only surface", () => {
    const text = surfacePrompt({ computer: null, browser: true });
    expect(text).toMatch(/happens in the built-in browser tab/);
    expect(text).toMatch(/no desktop computer this turn/);
    // The browser is only the screen: a coding engine's own shell and file tools still work.
    expect(text).not.toMatch(/file or shell computer/);
    expect(text).toContain("your own shell and file tools still work for ordinary code and file tasks");
    expect(text).toMatch(/Browser tab of the Screen panel/);
    expect(text).toMatch(/say in one short sentence where you are working/);
    expect(text).not.toMatch(/happens on the cloud computer/);
  });

  it("explains unavailable tools, and carries the pin line and the note", () => {
    expect(surfacePrompt({ computer: null, browser: false })).toContain("No computer or built-in browser tools are mounted");
    expect(surfacePrompt({ computer: "cloud", browser: false }, { pinned: "cloud" }))
      .toContain("This conversation is pinned to the cloud computer; changing places requires");
    expect(surfacePrompt({ computer: null, browser: false }, { note: " NOTE." })).toBe(" NOTE.");
  });

  it.each(["local", "vm", "cloud", "browser"] as const)("requires observed results on the actual %s tools", (place) => {
    const text = surfacePrompt({ computer: place === "browser" ? null : place, browser: place === "browser" });
    expect(text).toContain("verify its result before claiming success");
    expect(text).toContain("Announcing an action is not performing it");
    expect(text).toContain("never act on a different computer");
    expect(text).toContain("use DmzBot's mounted browser/computer tools first");
    expect(text).toContain("Do not substitute the provider's own desktop");
  });

  it("chooses and starts configured targets through chat instead of requiring menu nudges", () => {
    const text = surfacePrompt({ computer: null, browser: false }, { canSelect: true });
    expect(text).toContain("use select_computer with no arguments");
    expect(text).toContain("surface auto instead of asking them to operate the menu");
    expect(text).toContain("highlight the selected target");
    expect(text).toContain("when it needs desktop apps or capabilities the current Browser lacks, select an available computer");
    expect(text).toContain("then you must carry out the task");
    expect(text).not.toContain("ask the user to choose and connect a computer");
  });

  // The rules are the same for every turn that may choose, so a turn's system prompt carries them in its cached half; the
  // turn itself says only that it may.
  it("can leave the selection rules to the standing prompt and say only that this turn may choose", () => {
    for (const mounted of [{ computer: null, browser: false }, { computer: "cloud", browser: true }] as const) {
      const full = surfacePrompt(mounted, { canSelect: true });
      const short = surfacePrompt(mounted, { canSelect: true, selectionRules: false });
      expect(short).toContain("This turn you may choose where to work with select_computer");
      expect(short).not.toContain("use select_computer with no arguments");
      expect(full).toContain("use select_computer with no arguments");
      expect(surfacePrompt(mounted, { selectionRules: false })).toBe(surfacePrompt(mounted, {}));
    }
    const rules = computerSelectionPrompt();
    expect(rules).toContain("on a turn that says you may");
    for (const sentence of ["use select_computer with no arguments", "surface auto instead of asking them to operate the menu", "highlight the selected target",
      "then you must carry out the task", "select_computer can provision one for this computer task"]) {
      expect(rules).toContain(sentence);
      expect(surfacePrompt({ computer: null, browser: false }, { canSelect: true })).toContain(sentence);
    }
  });

  it("keeps explicit destinations and uses a turn-bound switch when supported", () => {
    const text = surfacePrompt({ computer: "local", browser: false }, { pinned: "local", canSelect: true });
    expect(text).toContain("select the requested available place");
    expect(text).toContain("changing places requires select_computer");
    expect(text).not.toContain("ask the user to change where this conversation works");
  });

  it("sends the person to the Screen panel, the place control both interface modes show", () => {
    const text = surfacePrompt({ computer: "cloud", browser: false }, { pinned: "cloud" });
    expect(text).toContain("explain the mismatch and ask the user to change where this conversation works in the Screen panel");
    expect(text).toContain("changing places requires the user's choice in the Screen panel, not a different tool name");
    expect(text).not.toContain("computer selector");
  });

  it("tells a bot in a thread a bot opened to report back, not to wait for a person at the Screen panel", () => {
    const mismatch = surfacePrompt({ computer: "vm", browser: false }, { botOpened: true });
    expect(mismatch).toContain("tell the bot that gave you this job which place you need and end your turn");
    expect(mismatch).not.toContain("ask the user to change where this conversation works");
    const none = surfacePrompt({ computer: null, browser: false }, { botOpened: true });
    expect(none).toContain("tell the bot that gave you this job which place you need and end your turn");
    expect(none).not.toContain("ask the user to choose where this conversation works");
    expect(surfacePrompt({ computer: "vm", browser: false }, { botOpened: true, canSelect: true }))
      .toBe(surfacePrompt({ computer: "vm", browser: false }, { canSelect: true }));
  });

  it("never offers the Local VM or This computer as places to choose", () => {
    const text = surfacePrompt({ computer: "cloud", browser: true }, { canSelect: true });
    expect(text).not.toContain("Local VM");
    expect(text).not.toContain("this computer is the user's host");
    expect(text).not.toContain("shared_computer");
  });
});

describe("surface parsing", () => {
  it("accepts only the four surfaces off the wire", () => {
    expect(parseSurface("browser")).toBe("browser");
    expect(parseSurface("cloud")).toBe("cloud");
    expect(parseSurface("box")).toBeUndefined();
    expect(parseSurface(42)).toBeUndefined();
    expect(parseSurface(undefined)).toBeUndefined();
  });

  it("folds both cloud backends into one surface", () => {
    expect(surfaceOfComputerKind("box")).toBe("cloud");
    expect(surfaceOfComputerKind("vps")).toBe("cloud");
    expect(surfaceOfComputerKind("vm")).toBe("vm");
    expect(surfaceOfComputerKind("local")).toBe("local");
    expect(surfaceOfComputerKind(null)).toBeNull();
  });
});

it("does not instruct use of a selected browser when no surface is mounted", () => {
  expect(surfacePrompt({ computer: null, browser: false }, { canSelect: true })).not.toContain("For online research");
  expect(surfacePrompt({ computer: null, browser: true })).toContain("For online research");
});

describe("cloudPlaceRefusal", () => {
  const engine = (patch: { computerMcp?: boolean }) => ({ name: "Llama", ...patch });

  it("lets every engine with computer tools use the cloud computer, whatever it runs on", () => {
    expect(cloudPlaceRefusal(engine({ computerMcp: true }), "works-on", "Scout")).toBeNull();
    expect(cloudPlaceRefusal(engine({ computerMcp: true }), "routine", "Scout")).toBeNull();
  });

  it("refuses an engine without computer tools as one state, its fix the same whatever the source", () => {
    const refused = cloudPlaceRefusal(engine({ computerMcp: false }), "works-on", "Scout")!;
    expect(refused).toMatchObject({ name: "PlaceUnavailableError", place: "cloud", row: { state: "cc-cannot", params: { bot: "Scout", model: "Llama" }, source: "works-on" } });
    expect(refused.message).toBe("Llama can't use a desktop. Choose a model that can, such as Claude or ChatGPT. Choose another model in Scout's settings.");
    for (const source of ["pin", "routine", "room"] as const) {
      expect(cloudPlaceRefusal(engine({}), source, "Scout")?.message).toBe(refused.message);
    }
  });
});

describe("computerToolsRefusal", () => {
  it("refuses a Tool selection without the computer with one action: the setting that changes it", () => {
    const refused = computerToolsRefusal({ deny: ["mcp:computer:*"] }, "works-on", "Scout")!;
    expect(refused).toMatchObject({ name: "PlaceUnavailableError", place: "cloud", row: { state: "cc-tools-off", params: { bot: "Scout" }, source: "works-on" } });
    const line = "What Scout can use doesn't include a desktop. Change what Scout can use in its settings.";
    expect(refused.message).toBe(line);
    for (const source of ["pin", "routine", "room"] as const) {
      expect(computerToolsRefusal({ allow: ["native:*"] }, source, "Scout")?.message).toBe(line);
    }
    expect(computerToolsRefusal({ allow: ["native:*"] }, "auto-pin", "Scout")?.message)
      .toBe("What Scout can use doesn't include a desktop. This conversation is back on Auto. Change what Scout can use in its settings.");
  });

  it("lets every selection that keeps a computer tool through", () => {
    expect(computerToolsRefusal(undefined, "works-on", "Scout")).toBeNull();
    expect(computerToolsRefusal({ allow: ["native:*", "mcp:computer:screenshot"] }, "works-on", "Scout")).toBeNull();
    expect(computerToolsRefusal({ deny: ["mcp:computer:exec"] }, "works-on", "Scout")).toBeNull();
  });
});

describe("placeUnavailable", () => {
  it("words a passing cause's way on by where the place came from, and never says Set Works on to Auto", () => {
    const cause = (source: "works-on" | "pin" | "auto-pin" | "routine" | "room") =>
      placeUnavailable("cloud", { state: "cc-no-start", params: { bot: "Scout" }, source }).message;
    expect(cause("works-on")).toBe("Scout's cloud desktop didn't start. Try again.");
    expect(cause("pin")).toBe("Scout's cloud desktop didn't start. Clear this conversation's place in the composer to continue.");
    expect(cause("auto-pin")).toBe("Scout's cloud desktop didn't start. This conversation is back on Auto. Send your message again.");
    expect(cause("routine")).toBe("Scout's cloud desktop didn't start. Change where this routine runs.");
    expect(cause("room")).toBe("Scout's cloud desktop didn't start.");
    expect(placeUnavailable("vm", { state: "place-failed", params: { bot: "Scout", cause: "The private desktop isn't ready." }, source: "works-on" }))
      .toMatchObject({ name: "PlaceUnavailableError", place: "vm", message: "The private desktop isn't ready. Check it in the Screen panel." });
  });

  it("keeps the whole cause: no row cuts it", () => {
    const long = `${"x".repeat(400)}.`;
    expect(placeUnavailable("vm", { state: "place-failed", params: { bot: "Scout", cause: long }, source: "works-on" }).message)
      .toBe(`${long} Check it in the Screen panel.`);
  });
});

describe("a connected app before any screen", () => {
  const RULE = "When a connected app can do the task, use it before any browser or screen. If that app is refused or fails, say so in one plain line with what fixes it (connecting it, or who can), and ask before doing the task on a screen instead.";
  it("is said wherever a browser or a screen is mounted", () => {
    for (const mounted of [{ computer: "local" as const, browser: true }, { computer: "local" as const, browser: false }, { computer: "cloud" as const, browser: true }, { computer: null, browser: true }]) {
      expect(surfacePrompt(mounted), JSON.stringify(mounted)).toContain(RULE);
    }
  });
  it("is not said where nothing on a screen can be done", () => {
    expect(surfacePrompt({ computer: null, browser: false })).not.toContain(RULE);
  });
});

describe("the label of a place", () => {
  it.each(["vm", "local"] as const)("reads a %s pin as the built-in browser, which is what it is", (pin) => {
    expect(surfaceLabel(pin)).toBe("the built-in browser");
  });
});

describe("files on the person's own computer", () => {
  const sentence = "A file or folder on the person's own computer";

  it("tells the bot such a file is out of this server's reach and asks for it to be attached, never naming a setting that does not exist", () => {
    const text = surfacePrompt({ computer: "cloud", browser: true }, { canSelect: true, ownFiles: { platform: "win32" } });
    expect(text).toContain(sentence);
    expect(text).toContain("a path such as C:\\Users\\…");
    expect(text).toContain("ask the person to attach the file to this conversation");
    expect(text).not.toContain("select_computer with surface");
    expect(text).not.toMatch(/Settings →/);
    expect(ownFilesSentence("darwin")).toContain("a path such as /Users/…");
  });

  it("says nothing of it to a bot only bots drive, or when the server doesn't ask", () => {
    expect(surfacePrompt({ computer: "cloud", browser: true }, { botOpened: true, ownFiles: { platform: "win32" } })).not.toContain(sentence);
    expect(surfacePrompt({ computer: "cloud", browser: true }, { canSelect: true })).not.toContain(sentence);
  });

  it("recognises a path only this computer's own disk has, by the platform it runs on", () => {
    for (const command of [
      "mkdir -p \"C:\\Users\\ana\\OneDrive\\Reports\"", "cp report.pdf C:/Users/ana/Desktop/", "dir %USERPROFILE%\\Documents",
      "type %OneDriveConsumer%\\notes.txt", "copy a.txt \\\\nas\\share\\a.txt",
    ]) expect(namesHostPath(command, "win32"), command).toBe(true);
    for (const command of [
      "ls /home/cua/workspace", "curl -s https://example.com/a:b", "echo \"ratio 3:1\"", "python3 make_report.py",
    ]) expect(namesHostPath(command, "win32"), command).toBe(false);
    expect(namesHostPath("cat '/Users/ana/Library/Mobile Documents/notes.txt'", "darwin")).toBe(true);
    expect(namesHostPath("ls /home/cua/Users/x", "darwin")).toBe(false);
    expect(namesHostPath(undefined, "win32")).toBe(false);
  });
});

describe("a bot saved on a place no server has", () => {
  it.each(["vm", "local"] as const)("reads a saved %s as the built-in browser when that is on, and as Off when not", (saved) => {
    expect(effectivePlace(saved, true)).toBe("browser");
    expect(effectivePlace(saved, false)).toBe("off");
  });

  it.each(["vm", "local"] as const)("keeps a conversation pinned to the cloud on a bot saved on %s, browser off: only the person's Off beats a pin", (saved) => {
    expect(resolveSurface({ destination: saved, pinnedSurface: "cloud", browserOn: false })).toMatchObject({ computer: "cloud", pinned: "cloud", note: "" });
    expect(isOffPlace(saved, "cloud", false)).toBe(false);
    expect(isOffPlace(saved, undefined, false)).toBe(true);
    expect(isOffPlace("off", "cloud", false)).toBe(true);
    expect(isOffPlace("cloud", saved, false)).toBe(false);
  });

  it.each(["vm", "local"] as const)("reads a conversation pinned to %s with the browser off as a browser pin it cannot honour", (pinned) => {
    const plan = resolveSurface({ destination: "cloud", pinnedSurface: pinned, browserOn: false });
    expect(plan).toMatchObject({ computer: "off", browser: false, pinned: "browser" });
    expect(plan.note).toContain("This conversation is pinned to the built-in browser, but its tools are unavailable");
    expect(plan.note).not.toContain("setting is Off");
  });

  it("leaves every other saved place as it is", () => {
    for (const browserOn of [true, false]) {
      for (const saved of ["cloud", "browser", "off", undefined, null] as const) expect(effectivePlace(saved, browserOn)).toBe(saved);
    }
  });

  it.each(["vm", "local"] as const)("gives a %s bot the turn of a browser bot, or of an Off bot with the browser off", (saved) => {
    expect(resolveSurface({ destination: saved, browserOn: true })).toEqual(resolveSurface({ destination: "browser", browserOn: true }));
    expect(resolveSurface({ destination: saved, browserOn: false })).toEqual(resolveSurface({ destination: "off", browserOn: false }));
  });

  it.each(["vm", "local"] as const)("reads a conversation pinned to %s the same way", (pin) => {
    for (const destination of ["cloud", undefined] as const) {
      expect(resolveSurface({ destination, pinnedSurface: pin, browserOn: true })).toEqual(resolveSurface({ destination, pinnedSurface: "browser", browserOn: true }));
      expect(resolveSurface({ destination, pinnedSurface: pin, browserOn: false })).toEqual(resolveSurface({ destination, pinnedSurface: "browser", browserOn: false }));
    }
  });
});

describe("a thread's own computer", () => {
  const turn = (worksOn: "cloud" | "vm" | "local" | "browser" | "off" | undefined, task?: { surface?: "cloud" | "vm" | "local" | "browser"; surfaceSource?: "user" | "auto" }) =>
    resolveSurface({ destination: worksOn, pinnedSurface: chosenPin(task), browserOn: true });

  it("runs on the thread's choice over the bot's, and on the bot's once cleared", () => {
    expect(turn("cloud", { surface: "browser", surfaceSource: "user" })).toMatchObject({ computer: "off", browser: true, pinned: "browser" });
    expect(turn("browser", { surface: "cloud", surfaceSource: "user" })).toMatchObject({ computer: "cloud", pinned: "cloud" });
    expect(turn(undefined, { surface: "cloud", surfaceSource: "user" })).toMatchObject({ computer: "cloud", pinned: "cloud" });
    expect(turn("cloud", {})).toMatchObject({ computer: "cloud", pinned: null });
    expect(turn(undefined, {})).toMatchObject({ computer: undefined, pinned: null });
  });

  it("takes an Auto pin for no choice of the person's, and lets the bot's Off beat any choice", () => {
    expect(turn("cloud", { surface: "browser", surfaceSource: "auto" })).toMatchObject({ computer: "cloud", pinned: null });
    expect(turn("off", { surface: "cloud", surfaceSource: "user" })).toMatchObject({ computer: "off", browser: false, pinned: null });
  });

  it("does not swap in another place when the thread's choice can't be had", () => {
    const plan = resolveSurface({ destination: "cloud", pinnedSurface: "browser", browserOn: false });
    expect(plan).toMatchObject({ computer: "off", browser: false, pinned: "browser" });
    expect(plan.note).toMatch(/No computer is mounted instead/);
  });
});

describe("a bot no computer is connected to", () => {
  const plan = (input: Partial<Parameters<typeof resolveSurface>[0]>) => resolveSurface({ destination: undefined, browserOn: true, computerOn: false, ...input });

  it("works in the browser it has, on Auto or set to the cloud", () => {
    expect(plan({})).toEqual({ computer: "off", browser: true, pinned: null, note: "" });
    expect(plan({ destination: "browser" })).toEqual({ computer: "off", browser: true, pinned: null, note: "" });
    expect(plan({ destination: "cloud" })).toMatchObject({ computer: "off", browser: true, pinned: null, note: expect.stringMatching(/no computer is connected/i) });
  });

  it("is given none by a conversation pinned to the cloud, and is told", () => {
    expect(plan({ pinnedSurface: "cloud" })).toMatchObject({ computer: "off", browser: true, pinned: null, note: expect.stringMatching(/no computer is connected/i) });
    expect(plan({ pinnedSurface: "cloud", browserOn: false })).toMatchObject({ computer: "off", browser: false, pinned: null });
    expect(plan({ pinnedSurface: "browser" })).toMatchObject({ computer: "off", browser: true, pinned: "browser", note: "" });
  });

  it("with no browser either has nowhere to work, and never hears that a person turned it off", () => {
    const nowhere = plan({ browserOn: false });
    expect(nowhere).toMatchObject({ computer: "off", browser: false, pinned: null });
    expect(nowhere.note).toMatch(/no computer and no built-in browser/i);
    expect(nowhere.note).not.toMatch(/Works on/);
    expect([isOffPlace(undefined, undefined, false, false), isOffPlace(undefined, "cloud", false, false)]).toEqual([true, true]);
    expect([isOffPlace(undefined, undefined, true, false), isOffPlace(undefined, "cloud", true, false)]).toEqual([false, false]);
  });

  it("stays Off where the person said Off", () => {
    expect(plan({ destination: "off" })).toEqual(resolveSurface({ destination: "off", browserOn: true }));
    expect(isOffPlace("off", undefined, true, false)).toBe(true);
  });

  it("reads its saved place as where it does work", () => {
    expect([effectivePlace(undefined, true, false), effectivePlace("cloud", true, false), effectivePlace("cloud", false, false)]).toEqual(["browser", "browser", "off"]);
    expect([effectivePlace(undefined, true), effectivePlace("cloud", false), effectivePlace("off", true, false)]).toEqual([undefined, "cloud", "off"]);
  });
});

// Decision of 2026-12-29 (2026-12-27-89): "not connected" is said only of what is not connected.
describe("a bot with no computer and no browser to give it", () => {
  const noteFor = (browserConnected: boolean, destination: "local" | "vm" | "cloud" | "off" | undefined) =>
    resolveSurface({ destination, browserOn: false, computerOn: false, browserConnected }).note;

  // Its browser is off in the app, or its AI cannot use one: neither is Off, and neither is "not connected".
  it("hears that its connected browser is not available, wherever it was set to work", () => {
    for (const saved of ["local", "vm", "cloud", undefined] as const) {
      expect(noteFor(true, saved), String(saved)).toContain("The built-in browser is connected to you but is not available this turn");
    }
    expect(noteFor(true, "off")).toContain("\"Works on\" setting is Off");
  });

  it("hears that nothing is connected when nothing is", () => {
    for (const saved of ["local", "vm"] as const) {
      expect(noteFor(false, saved), saved).toContain("No computer and no built-in browser are connected to you");
    }
  });
});
