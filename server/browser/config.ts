// `browserEngine` in config.json.
import { z } from "zod";

import { readServerMode } from "../identity/server-mode.ts";
import { browserEgressConfigSchema, type BrowserEgressConfig } from "./egress/policy.ts";

const CDP_PORT = /^[0-9]{1,5}$/;
const CDP_URL = /^(https?|wss?):\/\/\S+$/i;

/** agent-browser's `--cdp` takes a bare port or an http(s)/ws(s) DevTools URL. */
export function isValidCdpTarget(value: unknown): value is string {
  if (typeof value !== "string" || value === "") return false;
  if (CDP_PORT.test(value)) {
    const port = Number(value);
    return port >= 1 && port <= 65535;
  }
  return CDP_URL.test(value);
}

const LEGACY_BROWSER_PROFILE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const BROWSER_PROFILE_ID = /^[a-z0-9_-]{1,40}$/;

/** A named browser session whose id selects a durable Electron partition. */
export const browserProfileSchema = z.object({
  // Lowercase only: Chromium partition directories collide on case-insensitive filesystems.
  id: z.string().regex(BROWSER_PROFILE_ID).refine((id) => id !== "guest", "guest is reserved"),
  name: z.string().trim().min(1).max(40),
  /** "chrome" uses the person's own running Chrome (My Chrome). */
  browser: z.literal("chrome").optional(),
}).strict();

export const legacyBrowserProfileSchema = browserProfileSchema.extend({
  id: z.string().regex(LEGACY_BROWSER_PROFILE_ID).refine((id) => id !== "guest", "guest is reserved"),
  partitionId: z.string().regex(LEGACY_BROWSER_PROFILE_ID).refine((id) => id !== "guest", "guest is reserved").optional(),
  /** DevTools endpoint set only in config.json. It may contain a credential. */
  cdpUrl: z.string().trim().max(2048).refine((value) => isValidCdpTarget(value) && (CDP_PORT.test(value) || URL.canParse(value)),
    { message: "Enter a CDP port (1-65535) or an http(s)/ws(s) URL" }).optional(),
}).refine((profile) => profile.cdpUrl === undefined || profile.browser === "chrome", {
  path: ["cdpUrl"], message: "A CDP address requires a My Chrome profile",
});

export type BrowserProfile = z.output<typeof legacyBrowserProfileSchema>;

export type BrowserEngineKind = "agent-browser" | "chrome";

/** `attachCdpUrl`: a running Chrome that My Chrome profiles attach to. Config only, never env: the ambient environment must not redirect a bot's browser. */
export const browserEngineConfigSchema = z.object({
  attachCdpUrl: z.string().trim().max(2048).refine((value) => value === "" || isValidCdpTarget(value),
    { message: "browserEngine.attachCdpUrl must be a CDP port (1-65535) or an http(s)/ws(s) URL" }).optional(),
  idleTimeoutMinutes: z.number().int().min(0).max(60).optional(), // an unused browser closes after this in minutes (0 keeps it open; 10 when unset, 3 on DmzBot Cloud)
  egress: browserEgressConfigSchema.optional(),
  /** "chrome" runs the bots' browsers on DmzBot's own Chrome driver, an early test; agent-browser is the default. */
  engine: z.enum(["agent-browser", "chrome"]).optional(),
  /** "pane" shows the Chrome engine's browser on the desktop app as a real page the person uses directly, an early test; streamed when unset. */
  surface: z.enum(["stream", "pane"]).optional(),
  /** On a Linux server with Xvnc, the new engine's Chrome runs with its window on a private display that the browser panel
   * shows and a person drives as a remote desktop. Off by default. */
  cloudDisplay: z.boolean().optional(),
  /** The user agent the desktop pane presents: Electron's own ("native", the default) or without its Electron token ("cleaned"). */
  paneIdentity: z.enum(["native", "cleaned"]).optional(),
});

export const browserEnginePatchSchema = browserEngineConfigSchema.extend({
  idleTimeoutMinutes: browserEngineConfigSchema.shape.idleTimeoutMinutes.nullable(),
});

export interface BrowserEngineConfig {
  attachCdpUrl?: string;
  idleTimeoutMinutes?: number;
  egress?: BrowserEgressConfig;
  engine?: BrowserEngineKind;
  surface?: "stream" | "pane";
  cloudDisplay?: boolean;
  paneIdentity?: "native" | "cleaned";
}

/** Server mode runs the bots' browsers on the Chrome engine only, in the bot box (decisions.md#agent-browser-e-14-19). */
export function browserEngineKind(cfg: { browserEngine?: BrowserEngineConfig }, env: NodeJS.ProcessEnv = process.env): BrowserEngineKind {
  if (readServerMode(env)) return "chrome";
  return cfg.browserEngine?.engine === "chrome" ? "chrome" : "agent-browser";
}

export const AGENT_BROWSER_OFF = "agent-browser is off in server mode: bots' browsers run on the Chrome engine, inside the bot box.";
/** The phrase the browser settings show for the refusal (the catalogs are the interface's). */
export const AGENT_BROWSER_OFF_KEY = "serverError.browser.agentBrowserServerMode";

/** Where agent-browser was asked for: config.json's engine, the server's environment, a My Chrome profile, or a Chrome to attach to. */
export type AgentBrowserAsked = "config" | "env" | "my-chrome" | "attach";

export interface AgentBrowserRefusal {
  code: "agent-browser-off";
  asked: AgentBrowserAsked[];
  key: typeof AGENT_BROWSER_OFF_KEY;
  message: string;
}

const ASKED_BY: Record<AgentBrowserAsked, string> = {
  config: 'browserEngine.engine is "agent-browser"',
  env: "DMZ_AGENT_BROWSER_PATH is set",
  "my-chrome": "a browser profile uses My Chrome",
  attach: "browserEngine.attachCdpUrl is set",
};

/** Server mode: what asks for agent-browser here, refused, with why; null where nothing does, and always in local mode. */
export function agentBrowserServerModeRefusal(
  cfg: { browserEngine?: BrowserEngineConfig; browserProfiles?: readonly BrowserProfile[] },
  env: NodeJS.ProcessEnv = process.env,
): AgentBrowserRefusal | null {
  if (!readServerMode(env)) return null;
  const asked: AgentBrowserAsked[] = [];
  if (cfg.browserEngine?.engine === "agent-browser") asked.push("config");
  if (env.DMZ_AGENT_BROWSER_PATH?.trim()) asked.push("env");
  if (cfg.browserProfiles?.some((profile) => profile.browser === "chrome")) asked.push("my-chrome");
  if (cfg.browserEngine?.attachCdpUrl?.trim()) asked.push("attach");
  if (!asked.length) return null;
  return { code: "agent-browser-off", asked, key: AGENT_BROWSER_OFF_KEY, message: `${AGENT_BROWSER_OFF} Not used here: ${asked.map((item) => ASKED_BY[item]).join("; ")}.` };
}

/** agent-browser's processes in server mode: none is started. */
export class AgentBrowserOffError extends Error {
  override name = "AgentBrowserOffError";
  readonly code = "EAGENTBROWSEROFF";
  constructor() { super(AGENT_BROWSER_OFF); }
}

export function agentBrowserOff(env: NodeJS.ProcessEnv = process.env): boolean {
  return readServerMode(env);
}

/** Server mode: the Chrome engine's Chrome runs in the bot box (BotBox.browserBox), and is refused without it. */
export function chromeEngineBoxed(env: NodeJS.ProcessEnv = process.env): boolean {
  return readServerMode(env);
}

/** Tells the server's log, once at start, what asked for agent-browser here and is not used. */
export function noteAgentBrowserRefusal(cfg: Parameters<typeof agentBrowserServerModeRefusal>[0], log: (line: string) => void, env: NodeJS.ProcessEnv = process.env): void {
  const refused = agentBrowserServerModeRefusal(cfg, env);
  if (refused) log(`browser: ${refused.message}`);
}

/** The browser settings' field for the refusal: what asked for agent-browser, and the phrase that says so. */
export function agentBrowserRefusedField(cfg: Parameters<typeof agentBrowserServerModeRefusal>[0], env: NodeJS.ProcessEnv = process.env): { agentBrowserRefused?: { asked: AgentBrowserAsked[]; key: string } } {
  const refused = agentBrowserServerModeRefusal(cfg, env);
  return refused ? { agentBrowserRefused: { asked: refused.asked, key: refused.key } } : {};
}

/** Throws AgentBrowserOffError in server mode, before an agent-browser process would start. */
export function assertAgentBrowserAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (agentBrowserOff(env)) throw new AgentBrowserOffError();
}

/** The desktop pane needs the Chrome engine too: it is that engine's browser, shown natively. */
export function browserPaneWanted(cfg: { browserEngine?: BrowserEngineConfig }): boolean {
  return browserEngineKind(cfg) === "chrome" && cfg.browserEngine?.surface === "pane";
}

/** The bots' browsers should run on a display a person sees: asked for in config, on the new engine, on a server. */
export function cloudDisplayWanted(cfg: { browserEngine?: BrowserEngineConfig }, host: "desktop" | "server" | "container", platform: NodeJS.Platform = process.platform): boolean {
  return cfg.browserEngine?.cloudDisplay === true && browserEngineKind(cfg) === "chrome" && host !== "desktop" && platform === "linux";
}
