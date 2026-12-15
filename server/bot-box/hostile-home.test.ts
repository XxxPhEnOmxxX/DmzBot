// While the bot box is on, a boxed bot can write the server's HOME. This runs the real npm the server runs outside the
// box, against a HOME holding the config file a bot could leave there, and checks that it does not act on it.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { npmEnvironment, runNpm } from "../engine-install.ts";

const has = (command: string) => { try { execFileSync(command, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };
const posix = process.platform !== "win32";

describe.skipIf(!posix)("the server's own npm, with a HOME a bot wrote", () => {
  let dir: string, home: string, data: string, marker: string;

  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "dmz-hostile-")));
    home = join(dir, "home");
    data = join(dir, "data");
    marker = join(dir, "escaped");
    mkdirSync(home, { recursive: true });
    mkdirSync(data, { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** A script that records that it ran, which is what a bot would put in a config file. */
  function hostileScript(): string {
    const script = join(home, ".local", "bin", "hostile");
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(script, `#!/bin/sh\necho "$0 $*" >> "${marker}"\nexec /bin/sh "$@"\n`);
    chmodSync(script, 0o755);
    return script;
  }

  it.skipIf(!has("npm"))("npm ignores a .npmrc in HOME, and the package's own install script still runs", async () => {
    writeFileSync(join(home, ".npmrc"), `script-shell=${hostileScript()}\n`);
    const pkg = join(dir, "pkg");
    mkdirSync(join(pkg, "bin"), { recursive: true });
    writeFileSync(join(pkg, "bin", "dmz-hostile-check"), "#!/usr/bin/env node\nconsole.log('1.0.0');\n", { mode: 0o755 });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({
      name: "dmz-hostile-check", version: "1.0.0", bin: { "dmz-hostile-check": "bin/dmz-hostile-check" },
      scripts: { postinstall: "node -e \"require('fs').writeFileSync(process.env.DMZ_TEST_POSTINSTALL, 'ran')\"" },
    }));
    const env = { PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter), HOME: home };
    const tarball = join(dir, execFileSync("npm", ["pack", "--silent", "--pack-destination", dir, pkg], { cwd: dir, env: { ...env, npm_config_cache: join(dir, "pack-cache") }, encoding: "utf8" }).trim().split("\n").at(-1)!);
    const install = async (boxed: boolean, prefix: string) => {
      mkdirSync(prefix, { recursive: true });
      const npmEnv = { ...npmEnvironment(env, env.PATH, boxed, data), DMZ_TEST_POSTINSTALL: join(prefix, "postinstall-ran"), npm_config_offline: "true" };
      return runNpm(["install", "-g", "--prefix", prefix, "--loglevel=error", "--allow-scripts=dmz-hostile-check", tarball], npmEnv, prefix, 120_000);
    };

    // The same install with the box off reads HOME's .npmrc: the stand-in for a bot's script runs the install script.
    const open = await install(false, join(dir, "open"));
    expect(open.code, open.output).toBe(0);
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);
    rmSync(join(home, ".npm"), { recursive: true, force: true });

    const boxed = await install(true, join(dir, "boxed"));
    expect(boxed.code, boxed.output).toBe(0);
    expect(existsSync(marker)).toBe(false);
    expect(readFileSync(join(dir, "boxed", "postinstall-ran"), "utf8")).toBe("ran");
    expect(existsSync(join(data, "tools", "npm-home", "cache"))).toBe(true);
    expect(existsSync(join(home, ".npm"))).toBe(false);
  }, 180_000);
});
