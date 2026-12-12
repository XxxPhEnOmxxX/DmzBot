// Every address and password here is made up for the test.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CONFIG_PATCH_FIELDS, DATA_DIR, loadConfig } from "../config.ts";
import { createMailer, describeSmtp, saveSmtp, SMTP_PRESETS, SmtpConfigError } from "./smtp-config.ts";

const PASSWORD = "synthetic-smtp-pass";
const input = { preset: "custom" as const, host: "mail.example.test", port: 587, security: "starttls" as const, user: "bot@example.test", password: PASSWORD, from: "MegaDmz <bot@example.test>" };
const ENV = { DMZ_SIGNIN_SMTP_URL: "smtps://env%40example.test:env-secret@env.example.test:465" };

describe("SMTP settings", () => {
  it("has the two presets of the spec", () => {
    expect(SMTP_PRESETS.google).toEqual({ host: "smtp.gmail.com", port: 587, security: "starttls" });
    expect(SMTP_PRESETS.microsoft).toEqual({ host: "smtp.office365.com", port: 587, security: "starttls" });
  });

  it("is not configured with nothing saved and no environment", async () => {
    expect(describeSmtp({}, undefined)).toEqual({ configured: false, source: null, settings: null });
    expect(await createMailer({}, () => undefined)()).toBeNull();
  });

  it("saves the password to config.json and never reads it back", () => {
    saveSmtp(input);
    const file = join(DATA_DIR, "config.json");
    expect(JSON.parse(readFileSync(file, "utf8")).smtp.password).toBe(PASSWORD);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    const read = describeSmtp({}, loadConfig().smtp);
    expect(read).toEqual({
      configured: true,
      source: "settings",
      settings: { preset: "custom", host: "mail.example.test", port: 587, security: "starttls", user: "bot@example.test", from: "MegaDmz <bot@example.test>", passwordConfigured: true },
    });
    expect(JSON.stringify(read)).not.toContain(PASSWORD);
  });

  it("is not a field of the general settings route", () => {
    expect(Object.keys(CONFIG_PATCH_FIELDS)).not.toContain("smtp");
  });

  it("keeps the saved password only while the server and user stay the same", () => {
    saveSmtp(input);
    const { password, ...without } = input;
    saveSmtp({ ...without, port: 465, security: "tls" });
    expect(loadConfig().smtp).toMatchObject({ port: 465, password });
    expect(() => saveSmtp({ ...without, host: "elsewhere.example.test" })).toThrow(SmtpConfigError);
    expect(() => saveSmtp({ ...without, user: "other@example.test" })).toThrow(SmtpConfigError);
    expect(loadConfig().smtp).toMatchObject({ host: "mail.example.test", password });
    // A server with no user needs no password and keeps none.
    saveSmtp({ ...without, user: "" });
    expect(loadConfig().smtp).not.toHaveProperty("password");
  });

  it("refuses a sender or host with a line break", () => {
    expect(() => saveSmtp({ ...input, from: "a@example.test\r\nBcc: b@example.test" })).toThrow(SmtpConfigError);
    expect(() => saveSmtp({ ...input, host: "mail.example.test\n" + "x" })).toThrow(SmtpConfigError);
  });

  it("lets the environment variable win and says where the values come from", async () => {
    const read = describeSmtp(ENV, { ...input });
    expect(read).toEqual({
      configured: true,
      source: "env",
      settings: { preset: "custom", host: "env.example.test", port: 465, security: "tls", user: "env@example.test", from: "env@example.test", passwordConfigured: true },
    });
    expect(JSON.stringify(read)).not.toContain("env-secret");
    const sender = await createMailer(ENV, () => input)();
    expect(sender).toMatchObject({ from: "env@example.test" });
    expect(sender!.secrets).toContain("env-secret");
    expect(sender!.secrets).not.toContain(PASSWORD);
    expect((await createMailer({ ...ENV, DMZ_SIGNIN_SMTP_FROM: "noreply@example.test" }, () => undefined)())!.from).toBe("noreply@example.test");
  });

  it("is not configured, without quoting it, when the environment variable is unreadable", async () => {
    const env = { DMZ_SIGNIN_SMTP_URL: "not a url with env-secret" };
    expect(describeSmtp(env, input)).toEqual({ configured: false, source: "env", settings: null });
    expect(await createMailer(env, () => input)()).toBeNull();
  });

  it("reuses one transport until the settings change", async () => {
    let saved = input;
    const mailer = createMailer({}, () => saved);
    const first = (await mailer())!.transport;
    expect((await mailer())!.transport).toBe(first);
    saved = { ...input, host: "other.example.test" };
    expect((await mailer())!.transport).not.toBe(first);
  });
});
