// `pnpm dev` against a server in server mode (`pnpm dev:server`): Vite's proxy hands each request over as
// the company's reverse proxy would, with the public host, origin and scheme, and the session `pnpm dev:seed` wrote into
// the dev data folder. The browser keeps no cookie, and the server relaxes no rule. Without that file the proxy is the
// plain one. vite.config.ts imports this, vitest included: keep it free of the server's modules.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProxyOptions } from "vite";

import { APP_FRAME_SHELL_PATH } from "../shared/app-frame/shell.ts";

/** In the dev data folder, beside identity.db. */
export const DEV_SESSION_FILE = "dev-session.json";

/** Who the proxy presents the browser as. */
export interface DevCaller {
  publicUrl: string;
  cookie: string;
  email?: string;
}

const API = "/api";
const DESCRIPTOR = "/.well-known/dmzbot/environment";
/** Public links, read by anyone: handed over as they came, so a page's policy names the address the browser uses. */
const PUBLIC_LINKS = "/p/";

/** Vite's proxy to the server at `target`, as `caller` when there is one. The app frame's shell is the server's too. Only the API carries
 * the cookie. */
export function devProxy(target: string, caller: DevCaller | null): Record<string, ProxyOptions> {
  if (!caller) return { [API]: { ws: true, target }, [DESCRIPTOR]: { target }, [APP_FRAME_SHELL_PATH]: { target }, [PUBLIC_LINKS]: { target } };
  const publicUrl = new URL(caller.publicUrl);
  const asProxy = { host: publicUrl.host, origin: publicUrl.origin, "x-forwarded-proto": "https", "x-forwarded-for": "127.0.0.1" };
  return {
    [API]: { ws: true, target, headers: { ...asProxy, cookie: caller.cookie } },
    [DESCRIPTOR]: { target, headers: asProxy },
    [APP_FRAME_SHELL_PATH]: { target, headers: asProxy },
    [PUBLIC_LINKS]: { target },
  };
}

interface DevSessionFile {
  publicUrl: string;
  owner: { email: string; cookie: string };
  member: { email: string; cookie: string };
}

const isPerson = (value: unknown): value is { email: string; cookie: string } =>
  typeof value === "object" && value !== null && typeof (value as { email?: unknown }).email === "string" && typeof (value as { cookie?: unknown }).cookie === "string";

/** The caller `pnpm dev:seed` left in `dataDir`: the owner, or the person with DMZ_DEV_AS=member. Null with no file. */
export function readDevSession(dataDir: string, env: Record<string, string | undefined>): DevCaller | null {
  const file = join(dataDir, DEV_SESSION_FILE);
  if (!existsSync(file)) return null;
  let session: Partial<DevSessionFile>;
  try {
    session = JSON.parse(readFileSync(file, "utf8")) as Partial<DevSessionFile>;
  } catch (error) {
    throw new Error(`${file} is not JSON (${error instanceof Error ? error.message : String(error)}): run pnpm dev:seed again, or delete it`);
  }
  if (typeof session.publicUrl !== "string" || !isPerson(session.owner) || !isPerson(session.member)) {
    throw new Error(`${file} lacks the public address or a person's session: run pnpm dev:seed again, or delete it`);
  }
  const as = env.DMZ_DEV_AS?.trim() || "owner";
  if (as !== "owner" && as !== "member") throw new Error(`DMZ_DEV_AS must be owner or member, not ${JSON.stringify(as)}`);
  const person = as === "owner" ? session.owner : session.member;
  return { publicUrl: session.publicUrl, cookie: person.cookie, email: person.email };
}
