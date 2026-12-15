// Security: in server mode the Chrome engine's Chrome starts only inside the bot box (BotBox.browserBox), with the
// server's environment left out, and never without it. The ratchet in server/bot-box/every-bot-process.test.ts points
// here for server/browser/chrome/launch.ts; the box is asked for and refused in backends.test.ts, launcher.test.ts and
// engines.test.ts, and the real box runs Chrome in launch.linux.test.ts.
import { describe, expect, it } from "vitest";

import { CHROME_SECCOMP_FD, chromeCommand } from "./launch.ts";

const BOX = { bwrap: "/usr/bin/bwrap", options: ["--unshare-user", "--unshare-pid", "--tmpfs", "/tmp", "--die-with-parent", "--seccomp", String(CHROME_SECCOMP_FD)], seccomp: "/srv/dmz/.dmzbot/box/seccomp.bpf" };
const ENV = {
  PATH: "/usr/bin", LANG: "en_US.UTF-8", TZ: "Europe/Lisbon", HOME: "/srv/dmz",
  DMZ_BROWSER_PROFILE: "a1b2c3", CHROME_DEVEL_SANDBOX: "/opt/google/chrome/chrome-sandbox",
  DMZ_ANTHROPIC_API_KEY: "sk-ant-test-key", OPENAI_API_KEY: "sk-test-key", DMZ_SESSION_SECRET: "test-secret",
};
const ARGV = ["--remote-debugging-pipe", "--user-data-dir=/srv/dmz/.dmzbot/browser/profiles/p1", "--headless=new"];

describe("the command that starts the Chrome engine's Chrome", () => {
  it("in the box: bubblewrap with the box's options, the profile and the downloads bound back, HOME the box's /tmp, then Chrome", () => {
    const run = chromeCommand({ executablePath: "/opt/google/chrome/chrome", userDataDir: "/srv/dmz/.dmzbot/browser/profiles/p1", box: BOX, boxWritable: ["/srv/dmz/.dmzbot/browser/downloads/p1"] }, ARGV, ENV);
    expect(run.command).toBe("/usr/bin/bwrap");
    expect(run.args.slice(0, BOX.options.length)).toEqual(BOX.options);
    const rest = run.args.slice(BOX.options.length);
    expect(rest).toEqual([
      "--bind", "/srv/dmz/.dmzbot/browser/profiles/p1", "/srv/dmz/.dmzbot/browser/profiles/p1",
      "--bind", "/srv/dmz/.dmzbot/browser/downloads/p1", "/srv/dmz/.dmzbot/browser/downloads/p1",
      "--setenv", "HOME", "/tmp", "--", "/opt/google/chrome/chrome", ...ARGV,
    ]);
    expect(run.seccomp).toBe(BOX.seccomp);
  });

  it("in the box: only the box's environment, never the server's keys or settings", () => {
    const run = chromeCommand({ executablePath: "/opt/google/chrome/chrome", userDataDir: "/p", box: BOX }, ARGV, ENV);
    expect(run.env).toEqual({ PATH: "/usr/bin", LANG: "en_US.UTF-8", TZ: "Europe/Lisbon", HOME: "/srv/dmz", DMZ_BROWSER_PROFILE: "a1b2c3", CHROME_DEVEL_SANDBOX: "/opt/google/chrome/chrome-sandbox" });
  });

  it("in the box with a private mount namespace too: the namespace runs inside the box", () => {
    const run = chromeCommand({ executablePath: "/c/chrome", userDataDir: "/p", box: { ...BOX, seccomp: null }, wrap: { command: "/usr/bin/bwrap", args: ["--dev-bind", "/", "/", "--"] } }, ARGV, ENV);
    expect(run.args.slice(run.args.indexOf("--setenv"))).toEqual(["--setenv", "HOME", "/tmp", "--", "/usr/bin/bwrap", "--dev-bind", "/", "/", "--", "/c/chrome", ...ARGV]);
    expect(run.seccomp).toBeNull();
  });

  it("without a box: Chrome itself, or under its wrap, with the environment it was given, as before", () => {
    expect(chromeCommand({ executablePath: "/c/chrome", userDataDir: "/p" }, ARGV, ENV)).toEqual({ command: "/c/chrome", args: ARGV, env: ENV, seccomp: null });
    expect(chromeCommand({ executablePath: "/c/chrome", userDataDir: "/p", box: null, wrap: { command: "/w", args: ["-x"] } }, ARGV, ENV)).toEqual({ command: "/w", args: ["-x", "/c/chrome", ...ARGV], env: ENV, seccomp: null });
  });

  it("reads the seccomp filter on a descriptor past the DevTools pipe (3 and 4)", () => {
    expect(CHROME_SECCOMP_FD).toBe(5);
  });
});
