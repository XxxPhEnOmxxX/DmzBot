// A ref whose node the page replaced answers every action with the stale-ref the bot can act on (take a fresh snapshot),
// not with what Chrome says about a node that is no longer in the page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hostTimeout } from "../../testing/host-timeout.ts";
import type { CdpPage } from "./page.ts";
import { FixtureServer } from "./testing/fixtures.ts";
import { CHROME, inPageWorld, startChrome, type RunningChrome } from "./testing/real-chrome.ts";

const suite = CHROME ? describe : describe.skip;

suite("a ref whose node the page replaced", () => {
  let fx: FixtureServer;
  let run: RunningChrome;
  let page: CdpPage;
  let pages = 0;

  beforeAll(async () => {
    fx = await FixtureServer.start();
    run = await startChrome("stale-ref-actions");
    page = await run.browser.waitForPage();
  }, hostTimeout(180_000));

  afterAll(async () => {
    await run?.close();
    await fx?.close();
  });

  const refOf = (tree: string, role: string, name: string): string => {
    const line = tree.split("\n").find((entry) => entry.trimStart().startsWith(`- ${role} ${JSON.stringify(name)}`));
    const ref = /\[ref=(e\d+)\]/.exec(line ?? "")?.[1];
    if (!ref) throw new Error(`No ${role} "${name}" in:\n${tree}`);
    return ref;
  };

  /** Opens `html`, takes the snapshot, then has the page replace its body with `after`: the ref names a node that is gone. */
  async function staleRef(html: string, after: string, role: string, name: string): Promise<string> {
    await page.navigate(fx.page(`/p${++pages}`, `<!doctype html><meta charset="utf-8"><title>p${pages}</title>${html}`));
    const ref = refOf((await page.snapshot()).tree, role, name);
    await inPageWorld(() => page.evaluate(`document.body.innerHTML = ${JSON.stringify(after)}`, { world: "page" }));
    return ref;
  }

  const gone = { code: "stale-ref", message: /is no longer on the page\. Take a fresh snapshot and use its ref\./ };

  it("fill asks for a fresh snapshot, and types nothing into the replacement", async () => {
    const field = '<input aria-label="Name">';
    const ref = await staleRef(field, field, "textbox", "Name");
    await expect(page.fill({ ref }, "eve")).rejects.toMatchObject(gone);
    expect(await page.evaluate(`document.querySelector("input").value`)).toBe("");
  });

  it("type asks for a fresh snapshot", async () => {
    const field = '<input aria-label="Name">';
    const ref = await staleRef(field, field, "textbox", "Name");
    await expect(page.type({ ref }, "eve")).rejects.toMatchObject(gone);
    expect(await page.evaluate(`document.querySelector("input").value`)).toBe("");
  });

  it("select asks for a fresh snapshot", async () => {
    const list = '<select aria-label="Size"><option>Small</option><option>Large</option></select>';
    const ref = await staleRef(list, list, "combobox", "Size");
    await expect(page.select({ ref }, ["Large"])).rejects.toMatchObject(gone);
    expect(await page.evaluate(`document.querySelector("select").value`)).toBe("Small");
  });

  it("click and check ask for a fresh snapshot", async () => {
    const box = '<input type="checkbox" aria-label="Agree">';
    const ref = await staleRef(box, box, "checkbox", "Agree");
    await expect(page.click({ ref }, { timeoutMs: 300 })).rejects.toMatchObject(gone);
    await expect(page.check({ ref }, true, { timeoutMs: 300 })).rejects.toMatchObject(gone);
    expect(await page.evaluate(`document.querySelector("input").checked`)).toBe(false);
  });
});
