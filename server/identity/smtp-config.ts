// Which mail server server mode sends through: DMZ_SIGNIN_SMTP_URL when set, else the one saved in config.json. The
// password is write-only: it is saved, and no read gives it back.
import type { SmtpPreset, SmtpResponse, SmtpSecurity, SmtpSettingsInput } from "../../shared/identity/types.ts";
import { loadConfig, saveConfig } from "../config.ts";
import { smtpOptions } from "../sign-in-mail.ts";
import type { Mailer } from "./mail.ts";

export const SMTP_PRESETS: Record<Exclude<SmtpPreset, "custom">, { host: string; port: number; security: SmtpSecurity }> = {
  google: { host: "smtp.gmail.com", port: 587, security: "starttls" },
  microsoft: { host: "smtp.office365.com", port: 587, security: "starttls" },
};

export class SmtpConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SmtpConfigError";
  }
}

type Env = NodeJS.ProcessEnv;
const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|::1)$/i;
const TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };

/** The connection and sender in force, or null when there is none to use. */
function inForce(env: Env, saved: SmtpSettingsInput | undefined) {
  const url = env.DMZ_SIGNIN_SMTP_URL?.trim();
  if (url) {
    try {
      const options = smtpOptions(url);
      const from = env.DMZ_SIGNIN_SMTP_FROM?.trim() || options.auth?.user || "";
      return { source: "env" as const, options, from };
    } catch {
      // The URL holds the password, so nothing about it is repeated here.
      return null;
    }
  }
  if (!saved) return null;
  const secure = saved.security === "tls";
  const options = {
    host: saved.host,
    port: saved.port,
    secure,
    requireTLS: !secure && !LOOPBACK.test(saved.host),
    ...(saved.user ? { auth: { user: saved.user, pass: saved.password ?? "" } } : {}),
    ...TIMEOUTS,
  };
  return { source: "settings" as const, options, from: saved.from };
}

/** What the Security screen reads. */
export function describeSmtp(env: Env, saved: SmtpSettingsInput | undefined): Pick<SmtpResponse, "configured" | "source" | "settings"> {
  const current = inForce(env, saved);
  if (!current) return { configured: false, source: env.DMZ_SIGNIN_SMTP_URL?.trim() ? "env" : null, settings: null };
  const { options, source, from } = current;
  return {
    configured: Boolean(from),
    source,
    settings: {
      preset: source === "settings" ? saved!.preset : "custom",
      host: options.host,
      port: options.port,
      security: options.secure ? "tls" : "starttls",
      user: options.auth?.user ?? "",
      from,
      passwordConfigured: Boolean(options.auth?.pass),
    },
  };
}

/** Saves to config.json, keeping the saved password only for the same server and user: a changed address must never
 * receive a password typed for another one. */
export function saveSmtp(input: SmtpSettingsInput): void {
  if ([input.host, input.user, input.from].some((value) => /[\r\n\0]/.test(value))) throw new SmtpConfigError("a line break is not allowed");
  const saved = loadConfig().smtp;
  const next: SmtpSettingsInput = { ...input };
  if (!next.user) delete next.password;
  else if (next.password === undefined) {
    if (!saved?.password || saved.host !== next.host || saved.user !== next.user) throw new SmtpConfigError("type the password for this server and user");
    next.password = saved.password;
  }
  saveConfig({ smtp: next });
}

/** For the mail queue: one transport, made again only when the settings change. */
export function createMailer(env: Env = process.env, saved: () => SmtpSettingsInput | undefined = () => loadConfig().smtp): Mailer {
  let key = "";
  let transport: Promise<NonNullable<Awaited<ReturnType<Mailer>>>["transport"]> | undefined;
  return async () => {
    const current = inForce(env, saved());
    if (!current || !current.from) return null;
    const { options, from } = current;
    const nextKey = JSON.stringify(options);
    if (!transport || nextKey !== key) {
      key = nextKey;
      transport = import("nodemailer").then(({ createTransport }) => createTransport(options));
    }
    // The queue reads the password first and the user second.
    return { from, secrets: [options.auth?.pass ?? "", options.auth?.user ?? ""], transport: await transport };
  };
}
