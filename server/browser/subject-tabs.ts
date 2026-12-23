// The browser a bot's subjects share (audience.ts, ADR 0020, item 7). They share its sign-ins and nothing else: a tab or a
// download belongs to the turn that opened it, no other turn is told of it, and it is gone when that turn ends (Q557).
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { TurnOwner } from "../turn-resources.ts";
import type { CdpBrowser } from "./cdp/browser.ts";
import type { Download } from "./cdp/downloads.ts";
import type { CdpPage } from "./cdp/page.ts";
import type { Tab, TabRegistry } from "./tabs.ts";

const DOWNLOADS = "--entry";

/** Whether this profile is the one an audience's `--entry-` suffix names. */
export const sharedBySubjects = (key: string): boolean => /--entry-[0-9a-f]{16}$/u.test(key);

/** The name of a profile's downloads folder: marked for a subjects' browser, so a start can clear what a stop left. */
export const downloadsName = (key: string, hash: string): string => (sharedBySubjects(key) ? hash + DOWNLOADS : hash);

/** Deletes what turns cut off by the server's own end had downloaded. Called before any browser runs. */
export function clearSubjectDownloads(downloads: string): void {
  let names: string[] = [];
  try { names = readdirSync(downloads); } catch { return; }
  for (const name of names) if (name.endsWith(DOWNLOADS)) rmSync(join(downloads, name), { recursive: true, force: true });
}

/** A turn that called this browser. One ended owns nothing any more, and nothing its pages still do is anyone's. */
export interface TabOwner {
  readonly id: string;
  ended: boolean;
  front: Tab | null;
}

const idOf = (turn: Pick<TurnOwner, "threadId" | "generation">) => `${turn.threadId} ${turn.generation}`;

export class SubjectTabs {
  readonly #tabs: TabRegistry;
  readonly #turns = new Map<string, TabOwner>();
  /** By target, kept after a tab closes: its downloads and popups can still arrive. */
  readonly #pages = new Map<string, TabOwner>();
  readonly #downloads = new Map<Download, TabOwner | null>();
  /** The turn whose sign-in is being typed: fill_login's reads name no turn. */
  typing: TabOwner | null = null;

  constructor(tabs: TabRegistry) { this.#tabs = tabs; }

  /** Security invariant: a call that names no turn is refused, never answered with everyone's tabs. */
  join(turn: Pick<TurnOwner, "threadId" | "generation"> | undefined): TabOwner {
    if (!turn) throw new Error("The browser could not tell which conversation this call is from.");
    const id = idOf(turn);
    let owner = this.#turns.get(id);
    if (!owner) this.#turns.set(id, owner = { id, ended: false, front: null });
    return owner;
  }

  list(owner: TabOwner): Tab[] {
    return owner.ended ? [] : this.#tabs.list().filter((tab) => this.#pages.get(tab.page.targetId) === owner);
  }

  /** The registry as this turn sees it. */
  view(owner: TabOwner): Pick<TabRegistry, "get" | "list"> {
    return { list: () => this.list(owner), get: (id) => this.list(owner).find((tab) => tab.id === id) };
  }

  /** The turn's own tab in front, or the one it last had there when another turn's is. */
  active(owner: TabOwner, front: CdpPage | null | undefined): Tab | null {
    const mine = this.list(owner);
    owner.front = mine.find((tab) => tab.page === front) ?? mine.find((tab) => tab === owner.front) ?? mine.at(-1) ?? null;
    return owner.front;
  }

  /** The tab this turn asked for, closed again when the turn ended meanwhile. */
  async opened(page: CdpPage, owner: TabOwner, browser: CdpBrowser): Promise<void> {
    this.#pages.set(page.targetId, owner);
    if (!owner.ended) return;
    await browser.closePage(page).catch(() => undefined);
    throw new Error("The turn that asked for this tab has ended.");
  }

  /** A page Chrome opened belongs to the turn whose page opened it. False when that turn has ended. */
  adopted(page: CdpPage, browser: CdpBrowser): boolean {
    return !this.#ownerOf(page.targetId, browser)?.ended;
  }

  #ownerOf(targetId: string | null, browser: CdpBrowser): TabOwner | null {
    const known = targetId === null ? undefined : this.#pages.get(targetId);
    if (known || targetId === null) return known ?? null;
    const opener = browser.page(targetId)?.openerId;
    const owner = opener && opener !== targetId ? this.#ownerOf(opener, browser) : null;
    if (owner) this.#pages.set(targetId, owner);
    return owner;
  }

  /** Follows a download from its start; one that is no running turn's is dropped. */
  downloaded(download: Download, browser: CdpBrowser): void {
    if (!this.#downloads.has(download)) this.#downloads.set(download, this.#ownerOf(download.owner, browser));
    const owner = this.#downloads.get(download);
    if (!owner || owner.ended) void this.#discard(download, browser);
  }

  downloads(owner: TabOwner): Download[] {
    return owner.ended ? [] : [...this.#downloads].filter(([, whose]) => whose === owner).map(([download]) => download);
  }

  /** What the network gate refused the browser as a whole: this turn's only while no other running turn has a tab open. */
  notice(line: string | null, owner: TabOwner | null): string | null {
    return owner && [...this.#turns.values()].every((other) => other === owner || this.list(other).length === 0) ? line : null;
  }

  async #discard(download: Download, browser: CdpBrowser): Promise<void> {
    const { downloads } = browser;
    if (!downloads) return;
    if (download.state === "inProgress") await browser.connection.root.send("Browser.cancelDownload", { guid: download.guid }).catch(() => undefined);
    for (const name of [download.guid, download.id]) rmSync(join(downloads.dir, name), { recursive: true, force: true });
  }

  /** The turn is over: its tabs and downloads are nobody's at once, then closed and deleted. Null when it never came here. */
  end(turn: Pick<TurnOwner, "threadId" | "generation">, browser: CdpBrowser | null): Promise<void> | null {
    const owner = this.#turns.get(idOf(turn));
    if (!owner) return null;
    const tabs = this.list(owner), files = this.downloads(owner);
    this.#turns.delete(owner.id);
    owner.ended = true;
    if (!browser) return Promise.resolve();
    return Promise.all([
      ...tabs.map((tab) => browser.closePage(tab.page).catch(() => undefined)),
      ...files.map((download) => this.#discard(download, browser)),
    ]).then(() => undefined);
  }

  /** Chrome is gone, and every tab and download with it. */
  clear(): void {
    this.#pages.clear();
    this.#downloads.clear();
    for (const owner of this.#turns.values()) owner.front = null;
  }
}
