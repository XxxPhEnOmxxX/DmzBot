import type { RequestAuth } from "./request-auth.ts";

/** The app's own main process on this computer, asking its own server: the desktop's capability (request-auth.ts), from
 * no browser page and no paired phone, on a server the desktop runs and nobody else signs in to. Security: a renderer, a
 * bot's shell, the network and a shared or hosted workspace never are. */
export function desktopMainMover(auth: RequestAuth, place: { desktopManaged: boolean; managed: boolean }): boolean {
  return place.desktopManaged && !place.managed && auth.kind === "loopback" && auth.desktopMain === true && auth.trust !== "service"
    && auth.companionDevice === undefined;
}
