// Types the page shares across modules, and what the build defines for it.

declare global {
  /** The package.json version, inlined by Vite's define at build time. */
  const __APP_VERSION__: string;

  type DesktopCapabilities = {
    host: {
      platform: "darwin" | "linux" | "win32" | "other";
      label: string;
      session: "x11" | "wayland" | "headless" | "unknown";
      packaged: boolean;
    };
    screenPreview: {
      available: boolean;
      interaction: "direct" | "portal-picker" | "none";
      reasonCode?: string;
    };
    dictation: {
      available: boolean;
      engine: "apple-speech" | "windows-speech" | "fish-audio" | "none";
      onDevice: boolean;
      reasonCode?: string;
    };
    localComputer: {
      available: boolean;
      support: "supported" | "limited" | "unsupported";
      enabled: boolean;
      status: "disabled" | "checking" | "starting" | "ready" | "error" | "stopped" | "unavailable";
      reasonCode?: string;
      message?: string;
      driverPath?: string;
      driverVersion?: string;
      driverSource?: "bundled" | "environment" | "user-local" | "path" | "system-package";
      session?: "x11" | "wayland" | "headless" | "unknown";
      compositor?: "gnome-mutter" | "hyprland";
      /** Set with the Wayland seat-safety block: false on a desktop that isn't Ubuntu, which may have no Xorg session. */
      ubuntuDesktop?: boolean;
    };
  };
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
export type ServerInstall = "docker" | "source" | "other";
