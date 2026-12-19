// The shapes of the window's bridges (`window.ogb`) and of the places it lists, as the page reads them. In a browser none
// of these bridges exists; the pages that would use them ask first.

export type CloudSetupStep = "reserving" | "storage" | "starting" | "checking";

/** What this computer's screen says while the window can't show the place. `reason`: the Admin's words on why My Cloud
 * doesn't answer, in English; `cause`: the same as a code the page says in its own language; `machine`: a plan
 * problem's state; `other`: another DmzBot Cloud account is signed in; `name`: the team whose Cloud is being opened
 * or the server of the person's own a frozen copy goes back to (absent for My Cloud). */
export type HomeView = { name?: string } & (
  | { screen: "opening" | "waking" | "moving" }
  /** The Admin is setting it up (or a brand-new one's name isn't found yet, at `checking`): the step it reports. */
  | { screen: "setup"; step?: CloudSetupStep; slow?: true }
  /** `network`: My Cloud's page has failed to connect from this computer to its address (`host`) for about a minute while the
   * Admin knows of nothing wrong. `retryAt`: the Admin asked this app to wait (429), and it tries again by itself then. */
  | { screen: "offline"; reason?: string; cause?: "host" | "no_answer" | "network"; host?: string; retryAt?: number }
  | { screen: "signin"; other?: true }
  /** An operation of the Admin's own has the place down now (an update, resize, move, restore or start): what it is, and when
   * it is usually back, as the Admin says (cloud-operation.mjs). The window looks again by itself; nothing to press. */
  | { screen: "working"; operation: import("../../shared/cloud-operation.mjs").CloudOperation }
  /** `member`: a team's User, who can't subscribe or pay for it and is sent to its owner. */
  | { screen: "plan"; machine: "stopped" | "payment-problem" | "failed"; member?: true }
  /** A Cloud the session's list says isn't running, so nothing looks up its address: it has ended (`deleteAt`: when its kept
   * files are deleted), its checkout wasn't finished, or its payment has a problem; `removable` while its owner may take it
   * off their list. */
  | { screen: "ended" | "checkout" | "payment"; deleteAt?: number; removable?: true });

/** The window onto My Cloud once it is the person's home (preload `home`). */
export interface HomeBridge {
  /** This computer's screen only. */
  state(): Promise<HomeView>;
  onState(callback: (view: HomeView) => void): () => void;
  /** This computer's screen only: look again now. `pressed`: the person pressed Try again, which no wait for the next
   * sign-in code holds except the Admin's own 429. */
  retry(pressed?: boolean): Promise<HomeView>;
  /** This computer's screen only, once the person said yes there: the Cloud it shows leaves their list (absent: an older app). */
  remove?(): Promise<"removed" | "refused" | "gone" | "unsupported" | "failed">;
  /** This device's DmzBot Cloud sign-in, again; on My Cloud's page only from the person's click. */
  signIn(): Promise<void>;
  /** My Cloud's own page only: its session ended, so the app signs it in again by itself. */
  repair(): Promise<void>;
  /** My Cloud's own page only: the window reloaded it just now for its newer version. */
  updating?: boolean;
  /** The place's own page only (absent elsewhere, and in an app before it): what the Admin says has it down now, with a team's or
   * other Cloud's `name`, or null. */
  operation?(): Promise<(import("../../shared/cloud-operation.mjs").CloudOperation & { name?: string }) | null>;
}

export interface DesktopNoticesState {
  /** Notices this desktop has shown and someone closed, on whichever page of its window; This computer's own workspace
   * record counts too (an earlier close of the What's new popup). */
  seen: string[];
}

/** On every page this desktop's window shows: this computer's, My Cloud's or another saved server's. */
export interface DesktopNoticesBridge {
  state(): Promise<DesktopNoticesState>;
  seen(id: string): Promise<void>;
}

/** The desktop's own switch, the same on every port its page is served from. */
export interface DesktopAnalyticsBridge {
  /** null until a choice is saved; a server's page is told only false, when this desktop turned analytics off. */
  enabled(): boolean | null;
  /** This computer's page only: the id the app itself sends its usage events under; null with analytics off. */
  id?(): string | null;
  /** This computer's page only. */
  set?(enabled: boolean): Promise<void>;
}

/** The app's language on this computer, one pick for every page its window shows; main draws its menus, tray, dialogs and
 * notifications in it too. */
export interface DesktopLanguageBridge {
  /** A locale code, "" to follow the system, or null until one is picked on this computer. */
  choice(): string | null;
  set(language: string): Promise<boolean>;
  /** A pick made on another page of this desktop. */
  onChange(listener: (language: string) => void): () => void;
  /** The language this page shows, so menus, tray and dialogs never read in another one beside it. Older desktop apps lack it. */
  shown?(language: string): void;
}

/** The window's frame, this desktop's choice, as Settings reads and changes it. */
export interface WindowFrameState {
  on: boolean;
  /** The choice changes this window only when the app starts again (Windows). */
  restart: boolean;
}

/** The Admin's six colour swatches. */
export type CloudSwatch = "blue" | "green" | "amber" | "rose" | "violet" | "slate";

export type CloudColor = "blue" | "teal" | "purple" | "orange" | "red" | "yellow";

/** Why a saved computer or server can't be used now: `not-running` (it answered, nothing listens there, or a gateway
 * answered for it), `access-removed` (its sign-in was ended there), `needs-update`, `other-network` (a private network
 * other than this computer's), `tailscale-off` (here), `this-machine-only` (127.0.0.1 or localhost), `asleep` (the
 * private network lists it offline), `not-answering`, `address-unknown`, `certificate`, `something-else` (another app
 * answers there), `insecure` (plain http on the open internet, never contacted), `unreachable` (nothing more is known). */
export type PlaceReach =
  | "not-running" | "access-removed" | "needs-update" | "other-network" | "tailscale-off" | "this-machine-only" | "asleep"
  | "not-answering" | "address-unknown" | "certificate" | "something-else" | "insecure" | "unreachable";

/** A circle of the rail: a place the window can show, by its saved id (`local` for this computer). Names, colours and
 * states only: never an address. */
export interface RailPlace {
  id: string;
  name: string;
  color: CloudColor | null;
  /** This computer, a Cloud of the person's own (My Cloud included), a team's Cloud, a server they connected by hand, or an
   * account signed in here with no place of its own to show. */
  kind: "computer" | "cloud" | "team" | "server" | "account";
  /** A workspace of this computer's own, by its profile id: the default one is This Mac (or This PC), offered once My Cloud
   * is home. Its circle's menu renames it, changes its colour and removes it. */
  profile?: string;
  /** A workspace of this computer's own with a name of its own (`name`), not This Mac's. */
  named?: true;
  /** It opens once this bot, in the workspace that runs now, finishes what it is doing (empty: the bot isn't named). */
  settling?: string;
  /** With several accounts signed in here: which group it is in (a divider stands between groups). None with one account. */
  group?: string;
  /** With several accounts signed in here: the address of the account it belongs to. Only the rail's own page gets this. */
  email?: string;
  /** Its account's sign-in has ended: a click asks for the emailed code. */
  signIn?: true;
  /** False while there is nothing to open yet (a Cloud being made, with no address). */
  opens: boolean;
  active?: true;
  /** Being set up, 0 to 1 (0 while it waits for its payment). */
  progress?: number;
  /** Waiting for its payment. */
  waiting?: true;
  /** Something needs the person there: a line in that place's inbox, or a payment problem on a Cloud they own. */
  attention?: true;
  /** A server or computer of the person's own that signed in with their account. */
  server?: true;
  /** Not heard from in the last few minutes. */
  offline?: true;
  /** When the Admin last heard from it (ms). */
  lastSeenAt?: number;
  /** A server saved by hand that can't be used now, as this computer's own checks found it: why, as a code. */
  reach?: PlaceReach;
  /** Signed in, but only reachable on its own network: nothing to open from here. */
  ownNetwork?: true;
  /** Signed in and reachable, but not connected to this app yet: a click shows how to connect it. */
  pairs?: true;
  /** It runs an older release than the newest the Admin names: time to update it. */
  update?: { version: string; latest: string };
  /** Its colour is changed from the rail (a right-click on its circle): the swatch it shows, and why only its admins or a
   * sign-in may change it, if so. None for a Cloud still being made. */
  paint?: { swatch: CloudSwatch | null; locked?: "member" | "signed-out" };
  /** A Cloud of the person's own that has ended (or stopped): it opens its own screen, never its address. */
  ended?: true;
  /** Its owner may take this Cloud off their list (it ended, or was never paid for): its menu offers Remove from list. */
  removable?: true;
  /** A server connected by hand: Remove from list forgets it on this computer (this app signs out of it there). */
  forget?: true;
  /** A server connected by hand: its menu offers Rename, a name kept on this computer only. */
  renames?: true;
  /** A server of the person's own, theirs alone by its own word, that this computer's bots may move to: its menu offers
   * Make … my home. */
  makeHome?: true;
  /** This computer (or the workspace of its own that runs now) and My Cloud: its menu offers Show bots together, checked
   * while it is on (places-together.mjs). Absent where it is not offered. */
  together?: boolean;
}

/** ＋'s choices here: buying a Cloud, pasting a server's pairing link, typing its address on this computer's Settings, and
 * a new organization on the Team plan this account pays for (absent from an older app's main). */
/** `account`: Add another account (the rail's own page runs that sign-in). */
/** `local`: a new workspace of this computer's own. */
export interface RailAddChoices { cloud: boolean; link: boolean; address: boolean; organization?: boolean; account?: boolean; local?: boolean }

/** `beside`: a place's page, which never reads the list, learns that the window's rail stands beside it. */
export interface RailState {
  places: RailPlace[];
  add: RailAddChoices;
  beside?: true;
  /** The place a click on this rail is opening, until its page has loaded; `waking` while My Cloud is being woken for it. */
  switching?: { id: string; waking?: true };
}

/** A switch for whether one place may run commands on another, as the place keeping it said: `ready`, or why it can't be
 * read or set now. */
export interface CommandsBetween {
  from: OwnPlaceKey;
  to: OwnPlaceKey;
  on: boolean;
  state: "ready" | "asleep" | "outdated" | "refused" | "unreached";
}

/** Where a bot lives: this computer, or the person's My Cloud. */
export type BotHome = "computer" | "cloud";

/** A place's key in the one list: this computer, My Cloud, or a server of the person's own by `s` and the 8 hex the
 * bot link knows it by (shared/place-ids.ts, electron/own-places.mjs `ownPlaceKey`). Never an address. */
export type OwnPlaceKey = BotHome | `s${string}`;

/** How a place of the person's own is doing. `reconnecting`: it is being reached (an ssh tunnel is connecting, or reads
 * have failed for under two minutes). `signed-out`: this window's sign-in there ended. `outdated`: it is the person's own
 * and answered, but not with a list of bots this app can read. All but `ready` keep the bots it gave last. */
export type OwnPlaceState = "ready" | "asleep" | "waking" | "reconnecting" | "offline" | "signed-out" | "outdated";

/** A row of `places`: as a row of `other`, with `home` its place's key. */
export type OwnPlaceRow = Omit<PlaceBotRow, "home"> & { home: OwnPlaceKey };

/** One place of the person's own, as this computer's page lists it. */
export interface OwnPlace {
  key: OwnPlaceKey;
  kind: "this-computer" | "my-cloud" | "own-server" | "home-computer";
  /** The name the person saved a server under; null for this computer and My Cloud, which the page words itself. */
  name: string | null;
  /** A server's identity; null for this computer and My Cloud. */
  environmentId: string | null;
  state: OwnPlaceState;
  /** Epoch ms it last answered with its bots, kept through restarts for a server; null when it never did. */
  lastSeenAt: number | null;
  /** Its bots, each row's `home` its key. Rows kept from before a restart carry a name, a look and a department only.
   * Empty for the place whose page asked (`here`), which has its own. */
  bots: OwnPlaceRow[];
  sections: string[];
  newBot: boolean;
  /** The place whose page asked. */
  here?: true;
  /** The person's home place, where main knows it: at most one entry. */
  home?: true;
  /** The person turned this place off on its own (`setPlace`): not asked, and no bots. */
  off?: true;
  /** A server, while `features.placesWorkTogether` is on: how it works with this computer and with My Cloud. */
  link?: PlaceLink;
}

/** How a server's bots work with the person's other places (electron/bot-link-main.mjs `placeLink`). `link`: this
 * computer's link to it: `linked`, `held` (its SSH tunnel is down), `pairing`, or why it is not linked (`outdated`: its
 * version does not link yet; `refused`; `unreached`; `other-server`: another server answers at its address; and
 * `tunnel-down`, `no-server`); null while it was never asked. `cloud`, once linked: its own link to My Cloud: `linked`,
 * `asleep`, `offline`, `pairing`, or why not (`server-outdated`, `cloud-outdated`, `server-refused`, `cloud-refused`,
 * `unreached`, `cloud-unreached`). */
export interface PlaceLink {
  link: string | null;
  cloud?: string;
}

/** A bot of the other place, as the sidebar draws it. */
export interface PlaceBotRow {
  home: BotHome;
  id: string;
  /** Its address over the link between the two places (`link-<place key>-<id>`): the id of this place's stand-in record
   * for it, and what a room, a Chief or an automation here names it by. Absent while no link of this Cloud and account
   * is on; the row is listed all the same. */
  address?: string;
  threadId: string;
  name: string;
  title?: string;
  color?: string;
  avatarId?: string;
  mascotBody?: string;
  mascotFaceColor?: string;
  mascotBodyColor?: string;
  mascotMaterial?: string;
  chief?: true;
  waiting?: true;
  working?: true;
  unread?: true;
  /** The start of its newest message while that is words said (at most PREVIEW_MAX characters, Markdown as written):
   * its second line in the one list, as this page's own rows show theirs. Absent for a step, a card or a file. */
  preview?: string;
  /** The title of the conversation it has open there: its second line while no preview came. */
  chat?: string;
  /** The department it is in there, if any: where the one list draws it on the other page. */
  section?: string;
  /** Epoch ms its conversations last moved there (the newest thread's `updatedAt`): Unread's order across places. */
  lastAt?: number;
}

export interface PlacesTogetherState {
  v: 1;
  /** The person has a My Cloud and this computer is a place of its own: the switch is offered. */
  available: boolean;
  on: boolean;
  /** The place whose page asked. */
  here: BotHome;
  /** While the switch is on: the person's home place (My Cloud once their bots moved there), the same on both pages. The
   * one list shows its bots first and the other place's second, whichever page is open. Absent from older apps: this computer. */
  home?: BotHome;
  /** The other place's bots while the switch is on. `state`: how that place is doing: asleep, waking and offline keep the
   * bots it gave last; "signin" is a My Cloud this window has not signed in to yet, which lists none. */
  other: { home: BotHome; state: "ready" | "loading" | "asleep" | "waking" | "offline" | "signin"; bots: PlaceBotRow[];
    /** That place's departments in its own order, while it said them. */
    sections?: string[]; newBot?: boolean } | null;
  /** This computer's page only, while `features.allPlaces` and the switch are on: every place of the person's own, this
   * computer first, then My Cloud (the same rows as `other`), then each server that proved it is theirs alone. Absent
   * otherwise, and from older apps: `other` alone stands then. */
  places?: OwnPlace[];
  /** With `places`: the window's rail of places stands aside, since the list holds every place it had. */
  railAside?: true;
  /** While the switch is on: where the person put bots in the one list, kept for their account through restarts and the
   * switch going off. A bot with no entry is where its own place keeps it (home) or in its place's department (other). */
  arranged?: ArrangedBot[];
  /** This computer's page shows the one-time notice that this is on by default: the person never chose, and has not closed it. */
  notice?: true;
  /** With the notice, for a person whose home is My Cloud: this computer's own workspace now starts with the app. */
  profileHome?: true;
  /** This computer's page while the switch is offered: whether the person's Clouds may run commands on this computer now,
   * as lending says it (the notice's second switch). */
  commands?: boolean;
}

/** One bot's place in the one list: its key (`computer:<id>` or `cloud:<id>`), its department ("" for none, or the mark
 * for the place's own department, src/lib/one-list.ts LANDING_SECTION) and the key of the bot drawn just above it in that
 * list (null at its top). */
export interface ArrangedBot {
  key: string;
  section: string;
  after: string | null;
}

/** `window.ogb.placesTogether`: this computer's page and My Cloud's own page. */
export interface PlacesTogetherBridge {
  state(): Promise<PlacesTogetherState>;
  /** Turning it on is this computer's page's alone; main refuses it from My Cloud's page. */
  set(on: boolean, from?: "notice"): Promise<PlacesTogetherState>;
  /** Opens the other place at one of its listed bots. False when main does not list that bot. `place` (this computer's
   * page only): a listed server of the person's own, whose own page opens at that bot. */
  open(botId: string, place?: string): Promise<boolean>;
  /** This computer's page only: gets one of My Cloud's listed bots ready to open in this window (main opens the session
   * this computer's server forwards it with, waking My Cloud first if it sleeps). `ok` false: open it with `open` instead.
   * `key`: a listed server of the person's own instead of My Cloud, whose bot opens the same way. Older apps lack it. */
  openInPlace?(botId: string, fresh?: boolean, key?: string): Promise<{ ok: boolean }>;
  /** This computer's page only: turns one listed place (`cloud` or a server's key) off or back on by itself. Older apps lack it. */
  setPlace?(key: string, on: boolean): Promise<PlacesTogetherState>;
  /** This computer's page only: whether My Cloud is awake now, by the Admin's word (never asking My Cloud). */
  cloudAwake?(): Promise<boolean>;
  onChanged(callback: () => void): () => void;
  /** Keeps where the person moved bots in the one list; what main keeps now. Older apps lack it. */
  arrange?(entries: ArrangedBot[]): Promise<ArrangedBot[]>;
  /** The other place as the ＋ shows it: how it is doing and the AIs ready there (null while it can't be asked). Null with the switch off. */
  newBotChoice(): Promise<NewBotChoice | null>;
  /** Opens the other place, which makes a new bot there by its own rules. False with the switch off, and for a place
   * whose page would not hear it (`other.newBot` false: it runs a version from before this). `{ place }` (a server's key,
   * this computer's page only): nothing opened, as the page makes the bot there itself through this computer's server
   * and opens it in place. */
  newBot(place?: string): Promise<boolean | { place: string }>;
  /** This computer's page only: a listed place as the window's rail has it, for its menu in the list. Older apps lack it. */
  placeOnRail?(place: string): Promise<RailPlace | null>;
  /** The other place asked this one to make a new bot. */
  onNewBot(callback: () => void): () => void;
  /** This computer's page drew the notice of the default: from now on it is on. True when it is on now. Older apps lack it. */
  noticeShown?(): Promise<boolean>;
  /** The notice's second switch: whether My Cloud's bots may run commands on this computer. What it is now. */
  setCommands?(on: boolean): Promise<boolean>;
  /** The person closed the notice: it never shows again. */
  noticeDone?(): Promise<void>;
  /** This computer's page only, while every place works together: whether My Cloud and each server that links it may run
   * commands on each other, as the place keeping each says now. Older apps lack it. */
  commandsBetween?(): Promise<CommandsBetween[]>;
  /** One of those turned on or off; every one as it is after. */
  setCommandsBetween?(from: string, to: string, on: boolean): Promise<CommandsBetween[]>;
}

export interface NewBotChoice {
  home: BotHome;
  state: NonNullable<PlacesTogetherState["other"]>["state"];
  /** Each ready AI's name as the person sees it there, and its kind. */
  ais: Array<{ name: string; kind: string }> | null;
}

/** How a server saved by hand was installed, as its descriptor says, so the update command fits it. */
export type ServerInstall = "npx" | "global" | "docker" | "source" | "podman-service";

/** checking: the first look; connected; reconnecting / cantReach: a passing problem (cantReach after two minutes);
 * signedOut: it needs a new pairing code; insecure: a public http address, never contacted. */
export type ServerState = "checking" | "connected" | "reconnecting" | "cantReach" | "signedOut" | "insecure";

/** Why the last look at a server that can't be reached failed: `refused` (the computer answered, nothing listens on
 * that port), `timeout` or `noRoute` (nothing answered), `dns` (the name isn't known on this computer's networks),
 * `certificate`, `proxy` (a gateway in front answered for a stopped server), `notDmzBot` (something else answers there),
 * `unreachable` (anything else). Only while `state` is reconnecting or cantReach. */
export type ServerReachCause = "refused" | "timeout" | "noRoute" | "dns" | "certificate" | "proxy" | "notDmzBot" | "unreachable";

/** One saved server's row in Settings → Servers. `since`: when this state began (ms). `behind`: an older release than this app. */
/** `reach`: why it can't be used now, from what this computer's own check saw (place-reach.mjs). */
export interface ServerStatus { id: string; state: ServerState; since: number; version: string | null; behind: boolean; install: ServerInstall | null; cause?: ServerReachCause; reach?: PlaceReach }
