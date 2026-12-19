// The shapes of the window's bridges (`window.ogb`) and of the places it lists, as the page reads them. In a browser none
// of these bridges exists; the pages that would use them ask first.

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
