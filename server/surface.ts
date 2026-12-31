import type { Surface } from "../shared/wire.ts";
import { canWorkOnCloud, type CloudEngine } from "../shared/cloud-computer.ts";
import { canUseMcpServer } from "../shared/tool-scope.ts";
import { placeRowText, type PlaceRow, type PlaceSource } from "../shared/place-view.ts";
export type { Surface, PlaceSource };

/** The bot's "Works on" setting; undefined = Auto. */
export type Destination = Surface | "off" | undefined;

export type ComputerWant = "cloud" | "vm" | "local" | "off" | undefined;

export interface MountedSurfaces {
  computer: Surface | null;
  browser: boolean;
}

export interface SurfacePlan {
  computer: ComputerWant;
  browser: boolean;
  pinned: Surface | null;
  note: string;
  /** A bot opened this thread, so no person watches its Screen panel: a missing place is reported to that bot. */
  botOpened?: true;
}

const SURFACES: ReadonlySet<string> = new Set(["cloud", "vm", "local", "browser"]);

export function parseSurface(value: unknown): Surface | undefined {
  // SAFETY: the set membership check is the narrowing; only the four literals pass.
  return typeof value === "string" && SURFACES.has(value) ? (value as Surface) : undefined;
}

export function surfaceOfComputerKind(kind: "box" | "vps" | "vm" | "local" | null): Surface | null {
  if (kind === "box" || kind === "vps") return "cloud";
  return kind;
}

const NO_BROWSER_NOTE =
  " This bot is set to work in the built-in browser, but the built-in browser is switched off in App Settings, so you have no browser and no computer this turn — say so instead of guessing.";

const OFF_NOTE =
  " This bot's \"Works on\" setting is Off, so no computer and no built-in browser are mounted this turn: you cannot open a page, click, or type on any screen. If the user asks for something that needs one, tell them Works on is Off in this bot's settings — never claim you are opening a browser you do not have.";

const NOWHERE_NOTE =
  " No computer and no built-in browser are connected to you, so you cannot open a page, click, or type on any screen this turn. If the user asks for something that needs one, tell them it has to be connected to you first — never claim to have done it.";

const UNAVAILABLE_BROWSER_NOTE =
  " The built-in browser is connected to you but is not available this turn, and no computer is connected to you, so you cannot open a page, click, or type on any screen. If the user asks for something that needs one, say so — never claim to have done it.";

const NO_COMPUTER_NOTE =
  " This work was set to a cloud computer, but no computer is connected to you, so only the built-in browser is available this turn. If the task needs a computer, say so instead of guessing.";

export function computerSkippedNote(cause: string): string {
  const why = cause.trim().replace(/[\s.]+$/, "");
  return ` This turn answers a Team incidents report and your computer could not be prepared for it (${why}), so no computer is mounted: you cannot open, click or check anything on it this turn. Act through your teammates, or tell the person what only they can fix — never claim to have checked that computer yourself.`;
}

/** A saved `vm` or `local` names a place no server has: it reads as the built-in browser when that is on for the bot,
 * and as Off when not. So do Auto and the cloud for a bot with no computer. Read on every use; the record is never rewritten. */
export function effectivePlace<T>(saved: T, browserOn: boolean, computerOn = true): Exclude<T, "vm" | "local"> | "browser" | "off" {
  const none = saved === "vm" || saved === "local" || (!computerOn && (saved === undefined || saved === null || saved === "cloud"));
  return none ? (browserOn ? "browser" : "off") : saved as Exclude<T, "vm" | "local">;
}

/** Security invariant: a conversation pinned to a computer gives none to a bot that has none. */
export const heldPin = <T>(pinned: T, computerOn: boolean): T | undefined => (pinned === "cloud" && !computerOn ? undefined : pinned);

/** Whether a conversation is Off. The person's Off beats any pin; a saved place that only reads as Off (`vm` or `local`
 * with no browser) does not take a conversation's own pin away. A `vm` or `local` pin is a browser pin, never Off. */
export function isOffPlace(saved: unknown, pinned: unknown, browserOn: boolean, computerOn = true): boolean {
  return saved === "off" || pinned === "off" || (!heldPin(pinned, computerOn) && effectivePlace(saved, browserOn, computerOn) === "off");
}

/** One computer per turn, with the built-in browser beside it whenever the browser is on, so one task can use a website
 * and a desktop app at once. A person's pin beats the bot's default (only Off overrides it), an Auto pin yields to a Works on change, and a pin the turn cannot honour is reported, never swapped. */
export function resolveSurface(input: {
  destination: Destination;
  pinnedSurface?: Surface | null;
  browserOn: boolean;
  /** False when the bot has no computer (connections.ts). */
  computerOn?: boolean;
  /** The bot has the browser connected, whether or not the app has it on. */
  browserConnected?: boolean;
  botOpened?: boolean;
}): SurfacePlan {
  const plan = placeOf(input);
  return input.botOpened ? { ...plan, botOpened: true } : plan;
}

function placeOf(input: { destination: Destination; pinnedSurface?: Surface | null; browserOn: boolean; computerOn?: boolean; browserConnected?: boolean }): SurfacePlan {
  const { browserOn, computerOn = true, browserConnected } = input;
  if (!computerOn && input.destination !== "off") {
    const pinnedSurface = heldPin(input.pinnedSurface, computerOn), place = effectivePlace(input.destination, browserOn, computerOn);
    // A connected browser that the app or the AI leaves out this turn is not "not connected".
    if (!pinnedSurface && place === "off") return { computer: "off", browser: false, pinned: null, note: browserConnected ? UNAVAILABLE_BROWSER_NOTE : NOWHERE_NOTE };
    const plan = placeOf({ destination: place, pinnedSurface, browserOn });
    const asked = input.pinnedSurface ? input.pinnedSurface === "cloud" : input.destination === "cloud";
    return asked ? { ...plan, note: plan.browser ? NO_COMPUTER_NOTE : plan.note } : plan;
  }
  const destination = effectivePlace(input.destination, browserOn);
  // A `vm` or `local` pin is a browser pin whether the browser is there or not; an Off pin was answered above.
  const read = effectivePlace(input.pinnedSurface ?? null, true);
  const pin = read === "off" ? null : read;
  if (isOffPlace(input.destination, input.pinnedSurface, browserOn)) {
    return { computer: "off", browser: false, pinned: null, note: OFF_NOTE };
  }
  if (pin === "browser") {
    if (browserOn) return { computer: "off", browser: true, pinned: "browser", note: "" };
    // A missing browser is not permission to act on the host instead.
    return { computer: "off", browser: false, pinned: pin,
      note: " This conversation is pinned to the built-in browser, but its tools are unavailable this turn. No computer is mounted instead. Do not claim to have used it; a different place must be selected before acting there." };
  }
  if (pin) return { computer: pin, browser: browserOn, pinned: pin, note: "" };
  if (destination === "browser") {
    return browserOn
      ? { computer: "off", browser: true, pinned: null, note: "" }
      : { computer: "off", browser: false, pinned: null, note: NO_BROWSER_NOTE };
  }
  if (destination !== undefined) {
    return { computer: destination, browser: browserOn, pinned: null, note: "" };
  }
  return { computer: undefined, browser: browserOn, pinned: null, note: "" };
}

/** On Auto, work handed over by another bot runs on the receiving bot's own cloud computer when it has one (asleep or awake): the handoff cannot pick a place itself. Auto still never creates one; Works on, a pin, a person's turn and a consult keep their usual place. */
/** Work another bot handed over: a child node (a person's own root also runs as "work" when it resumes), never a consult. */
export function isHandedWork(node: { parentId?: string; mode: string } | undefined): boolean {
  return Boolean(node?.parentId && node.mode !== "consult");
}

export function handoffUsesOwnCloud(input: { plan: Pick<SurfacePlan, "computer">; handoffWork: boolean; ownCloudState: string | null | undefined }): boolean {
  return input.handoffWork && input.plan.computer === undefined && Boolean(input.ownCloudState);
}

/** Best effort: an unreachable Boat service counts as no cloud computer after `ms`, so a handoff still starts promptly.
 * `unavailable` marks a failed or slow lookup, which is not a confirmed "no cloud computer". */
export function ownCloudStateWithin(status: Promise<{ box?: { state?: string | null } | null }>, ms = 3_000): Promise<{ state: string | null | undefined; unavailable: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unavailable = { state: undefined, unavailable: true };
  return Promise.race([
    status.then((result) => ({ state: result.box?.state, unavailable: false }), () => unavailable),
    new Promise<typeof unavailable>((resolve) => { timer = setTimeout(() => resolve(unavailable), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Opens the built-in browser for a turn. Beside a computer it is extra: a browser that fails to open is left out and
 * the turn goes on with the computer alone, never failed. Where the browser is the only place, its failure stands. */
export async function openBrowserBeside<T>(open: () => Promise<T | null>, computer: Surface | null, skipped: (error: unknown) => void): Promise<T | null> {
  try {
    return await open();
  } catch (error) {
    if (!computer) throw error;
    skipped(error);
    return null;
  }
}

export function browserIsThePlace(plan: SurfacePlan): boolean {
  return plan.computer === "off" && plan.browser;
}

/** The conversation's pin as a person chose it: a pin a turn made on its own (auto) is none. */
export function chosenPin(task: { surface?: Surface; surfaceSource?: "user" | "auto" } | undefined): Surface | null | undefined {
  return task?.surfaceSource === "auto" ? null : task?.surface;
}

/** Where a turn's pinned place came from. A pin a turn made on its own to the place Works on already names is Works on:
 * the person chose that place, so it is never asked for again (only a turn on Auto asks before using this computer). */
export function pinSource(pinned: Surface, task: { surfaceSource?: "user" | "auto" } | undefined, destination: Destination): PlaceSource {
  if (task?.surfaceSource !== "auto") return "pin";
  return pinned === destination ? "works-on" : "auto-pin";
}

export function cloudPlaceRefusal(engine: CloudEngine & { name: string }, source: PlaceSource, bot: string): PlaceUnavailableError | null {
  if (canWorkOnCloud(engine)) return null;
  return placeUnavailable("cloud", { state: "cc-cannot", params: { bot, model: engine.name }, source });
}

export function computerToolsRefusal(toolScope: unknown, source: PlaceSource, bot: string): PlaceUnavailableError | null {
  if (canUseMcpServer(toolScope, "computer")) return null;
  return placeUnavailable("cloud", { state: "cc-tools-off", params: { bot }, source });
}

export class PlaceUnavailableError extends Error {
  readonly place: Surface;
  readonly row: PlaceRow;
  constructor(place: Surface, row: PlaceRow) {
    super(placeRowText(row));
    this.name = "PlaceUnavailableError";
    this.place = place;
    this.row = row;
  }
}

export function placeUnavailable(place: Surface, row: PlaceRow): PlaceUnavailableError {
  return new PlaceUnavailableError(place, row);
}

export function surfaceLabel(surface: Surface): string {
  switch (surface) {
    case "cloud":
      return "the cloud computer";
    case "vm":
    case "local":
    case "browser":
      return "the built-in browser";
  }
}

/** A connected app does a task more cheaply and surely than any screen, and one that is refused or broken is the person's
 * to fix: worked around on a screen, it stays broken and they never hear why. */
const CONNECTED_APP_FIRST =
  " When a connected app can do the task, use it before any browser or screen. If that app is refused or fails, say so in one plain line with what fixes it (connecting it, or who can), and ask before doing the task on a screen instead.";

/** Both surfaces stay mounted for the whole turn: a task that needs a website and a desktop app uses each for its part. */
const BOTH_IN_ONE_TASK =
  "Both stay available for the whole turn, so one task can use each for its own part (for example a website in the built-in browser and a desktop app or file on the computer) without asking anyone to switch; keep any one website on one surface for the whole task, and say in one short sentence which surface you move to.";

const RESTATE_SENTENCE =
  " Before your first action on a screen or page in a task, say in one short sentence where you are working, using that same name.";

const PLACE_CONTROL = "the Screen panel";
/** surfacePrompt swaps exactly this phrase when select_computer is mounted. */
const ASK_TO_SWITCH = `explain the mismatch and ask the user to change where this conversation works in ${PLACE_CONTROL}`;
const REPORT_BACK = "tell the bot that gave you this job which place you need and end your turn, because no person watches this conversation";

const SURFACE_AUTHORITY =
  ` For browser and computer tasks, use DmzBot's mounted browser/computer tools first: inspect the target, perform the action, and verify its result before claiming success. Discover deferred tools by their server/name when needed. Do not substitute the provider's own desktop, a shell-launched browser, or another automation path for the selected DmzBot surface. Ordinary code and file tasks may still use their normal tools. Announcing an action is not performing it. A request naming another place does not move these tools: the cloud computer is remote, and the built-in browser is a separate browser. If the requested place differs from the mounted one, ${ASK_TO_SWITCH}; never act on a different computer.`;

/** A path only this computer's own disk has, by the platform this server runs on; another place never has it. */
const HOST_PATHS: Partial<Record<NodeJS.Platform, { pattern: RegExp; example: string }>> = {
  win32: { pattern: /(?:^|[\s"'`=(,;|>])(?:[A-Za-z]:[\\/]|\\\\[^\\\s]+\\|%(?:USERPROFILE|HOMEPATH|OneDrive\w*)%)/i, example: "C:\\Users\\…" },
  darwin: { pattern: /(?:^|[\s"'`=(,;|>])\/Users\/[^/\s"']/, example: "/Users/…" },
  linux: { pattern: /(?:^|[\s"'`=(,;|>])\/home\/(?!cua(?![\w.-]))[\w.-]/, example: "/home/…" },
};

/** Whether a command names a path on this computer's own disk, which a Private desktop never has. */
export function namesHostPath(command: unknown, platform: NodeJS.Platform = process.platform): boolean {
  return typeof command === "string" && Boolean(HOST_PATHS[platform]?.pattern.test(command));
}

/** Files on the person's own computer never reach this server unless attached: say so, rather than send the bot to a place that does not exist. */
export function ownFilesSentence(platform: NodeJS.Platform = process.platform): string {
  const example = HOST_PATHS[platform]?.example;
  return ` A file or folder on the person's own computer (${example ? `a path such as ${example}, ` : ""}their Desktop, Documents, Downloads or OneDrive, or "my PC") is out of this server's reach, and no setting or menu changes that, so never name one: ask the person to attach the file to this conversation.`;
}

/** How to choose a computer on a turn that may: the same for every such turn, so it can sit in the cached half of the
 * system prompt (computerSelectionPrompt) while a turn says only that it may (SELECTION_HERE). */
const SELECTION_RULES = " For a screen task, use select_computer with no arguments when you need to see the actual available targets, and pick the requested place from its result; if the user left the place open, use a suitable available target or surface auto instead of asking them to operate the menu. Browser-only work can stay in Browser; when it needs desktop apps or capabilities the current Browser lacks, select an available computer without asking the user to switch it manually. Choose before acting, and do not repeat completed actions if the task continues elsewhere. DmzBot can start an existing configured computer and highlight the selected target; if the right tools are already mounted, use them directly. On a pending switch, end this turn: the original request resumes automatically with the new tools, and then you must carry out the task. Ask for input only for a genuine blocker (missing setup, a required sign-in, an approval). If no suitable computer is running but its provider is configured, select_computer can provision one for this computer task; reuse existing resources first, and never provision just for ordinary chat or inspection.";
const SELECTION_HERE = " This turn you may choose where to work with select_computer, by your rules for choosing a computer.";

/** The standing half of choosing a computer, for a bot whose turns may choose; SELECTION_HERE says which turns do. */
export function computerSelectionPrompt(): string {
  return ` Choosing a computer, on a turn that says you may:${SELECTION_RULES}`;
}

/** Built from what was actually mounted, never from the setting, so the model is only told about tools it can call.
 */
/** Left out for a bot whose own shell and file tools are turned off. */
export const OWN_SHELL_STILL_WORKS = ", but your own shell and file tools still work for ordinary code and file tasks, if you have them";

export function surfacePrompt(
  mounted: MountedSurfaces,
  opts: { pinned?: Surface | null; note?: string; canSelect?: boolean; selectionRules?: boolean; botOpened?: boolean;
    /** A path on the person's own computer is not reachable from this server: the platform it runs on, for the example. */
    ownFiles?: { platform: NodeJS.Platform } } = {},
): string {
  const reportBack = opts.botOpened && !opts.canSelect;
  const computer = mounted.computer ? surfaceLabel(mounted.computer) : null;
  let text = "";
  if (computer && mounted.browser) {
    // The two browsers usually share no cookies: "Web tasks → the built-in browser" alone sent a bot whose site was
    // signed in on the computer to a signed-out tab, where it asked the person to sign in again.
    text =
      ` Two surfaces are mounted this turn: the built-in browser (the browser server's browser_navigate, browser_snapshot, browser_click, browser_fill and friends) and ${computer} (the computer server's tools). Web tasks → the built-in browser. Desktop apps, files and shell → ${computer} tools. ${BOTH_IN_ONE_TASK} If you need the user to sign in, say which surface — the Browser tab or ${computer}. The built-in browser and ${computer} may not share sign-ins. When you pick the surface for a new task and the user did not name a place, if you already saw its site signed in on ${computer} with the account it needs, pick ${computer} instead of the Browser tab, unless the task needs something already in the Browser tab, such as a cart; if the site turns out signed out on ${computer}, use the Browser tab when it is signed in there.`;
  } else if (computer) {
    text =
      ` Everything you do on screen happens on ${computer}, web pages included, through its own browser; there is no separate built-in browser this turn. If you need the user to sign in, tell them it is on ${computer}.`;
  } else if (mounted.browser) {
    text =
      ` Everything you do on screen happens in the built-in browser tab; there is no desktop computer this turn${OWN_SHELL_STILL_WORKS}. If you need the user to sign in, tell them it is in the Browser tab of the Screen panel.`;
  }
  if (text) text += RESTATE_SENTENCE + (opts.canSelect
    ? SURFACE_AUTHORITY.replace(ASK_TO_SWITCH, "inspect connected choices with select_computer and select the requested available place; on a pending result end this turn so DmzBot can reconnect the correct tools and continue the original request")
    : reportBack ? SURFACE_AUTHORITY.replace(ASK_TO_SWITCH, REPORT_BACK) : SURFACE_AUTHORITY);
  else if (!opts.note && !opts.canSelect) {
    text = ` No computer or built-in browser tools are mounted this turn. You cannot open apps, click, or inspect a screen through DmzBot. If asked for screen work, ${reportBack ? REPORT_BACK : "explain this and ask the user to choose where this conversation works in the Screen panel"}; do not claim to have opened or checked it.`;
  }
  if (opts.pinned) {
    text += ` This conversation is pinned to ${surfaceLabel(opts.pinned)}; changing places requires ${opts.canSelect ? "select_computer or " : ""}the user's choice in ${PLACE_CONTROL}, not a different tool name.`;
  }
  if (opts.canSelect) text += opts.selectionRules === false ? SELECTION_HERE : SELECTION_RULES;
  if (opts.canSelect && !computer && !mounted.browser) text += " No computer or browser tools are mounted yet; select_computer is the way to connect them before screen work, not a reason to claim you already performed it.";
  if (computer || mounted.browser) text += CONNECTED_APP_FIRST;
  if (computer || mounted.browser) text += " For online research, use the selected DmzBot browser when a search service is unavailable. A failed tool proves only that this attempt failed, not that every browser is unavailable. Inspect the current page after navigation; report a sign-in page, redirect or error as such. A completed model turn is not proof that the user's task succeeded.";
  if (opts.ownFiles && !reportBack) text += ownFilesSentence(opts.ownFiles.platform);
  return text + (opts.note ?? "");
}
