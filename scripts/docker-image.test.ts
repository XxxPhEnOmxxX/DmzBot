import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { cloudHomeConfiguration } from "../server/cloud-home.ts";
import { cloudHomeChildEnvironments } from "../server/cloud-home-start.ts";
import { DATA_FORMAT } from "../server/data-format.ts";

// The published images: the self-hosted server (the default target) and the
// Cloud home. A pull downloads every layer whose digest changed, and a layer's
// digest changes when anything beneath it does.
const dockerfile = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
const workflow = parse(readFileSync(new URL("../.github/workflows/docker.yml", import.meta.url), "utf8"));

interface Step { op: string; args: string }
interface Stage { name: string; from: string; platform?: string; steps: Step[] }

function stages(text: string): Stage[] {
  const all: Stage[] = [];
  let pending = "";
  for (const line of text.split("\n")) {
    if (/^\s*#/.test(line) || (!pending && !line.trim())) continue;
    pending += line.endsWith("\\") ? `${line.slice(0, -1)} ` : line;
    if (line.endsWith("\\")) continue;
    const [, op, args] = /^\s*(\S+)\s*([\s\S]*)$/.exec(pending)!;
    pending = "";
    if (op.toUpperCase() === "FROM") {
      const [, platform, from, name] = /^(?:--platform=(\S+)\s+)?(\S+)(?:\s+AS\s+(\S+))?$/i.exec(args.trim())!;
      all.push({ name: name ?? `#${all.length}`, from, platform, steps: [] });
    } else all.at(-1)?.steps.push({ op: op.toUpperCase(), args: args.trim() });
  }
  return all;
}

const all = stages(dockerfile);
/** Every instruction a target's image is built from, its parents' first. */
function chain(target: string): Step[] {
  const stage = all.find(s => s.name === target);
  if (!stage) throw new Error(`the Dockerfile has no ${target} stage`);
  return [...(all.some(s => s.name === stage.from) ? chain(stage.from) : []), ...stage.steps];
}
const shipped = () => all.filter(s => s.name !== "build" && s.name !== "edge" && s.name !== "tunnel").flatMap(s => s.steps);
const npmInstall = (step: Step) => step.op === "RUN" && /\bnpm install\b/.test(step.args);
const browserRun = () => chain("runtime").find(step => step.op === "RUN" && step.args.includes("agent-browser install"))!;
// The keys step parses Chrome for Testing's JSON with jq, as on GitHub's runners.
const jq = process.platform === "win32" ? "" : spawnSync("sh", ["-c", "command -v jq"], { encoding: "utf8" }).stdout.trim();

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("container images", () => {
  it("gives the self-hosted server the bots' sandbox and says it is a server; the Cloud home keeps its own role", () => {
    const server = chain("server");
    const cloud = chain("cloud-home");
    expect(server.some((step) => step.op === "RUN" && /apt-get install[^&]*\bbubblewrap\b[^&]*\bsocat\b/.test(step.args) && step.args.includes("bwrap --version") && step.args.includes("perl -e"))).toBe(true);
    expect(server.filter((step) => step.op === "ENV").some((step) => /\bDMZ_SERVER_IMAGE=1\b/.test(step.args))).toBe(true);
    // Not DMZ_IMAGE, which an install's .env uses for the image's name and `env_file: .env` would put over the marker.
    expect(server.filter((step) => step.op === "ENV").some((step) => /\bDMZ_IMAGE=/.test(step.args))).toBe(false);
    expect(cloud.filter((step) => step.op === "ENV").some((step) => /\bDMZ_(SERVER_)?IMAGE=/.test(step.args))).toBe(false);
  });

  it("keeps the self-hosted server the default target, and Cloud home a target of the same file", () => {
    expect(all.at(-1)!.name).toBe("server");
    expect(all.find(s => s.name === "cloud-home")!.from).toBe("runtime");
    expect(all.find(s => s.name === "server")!.from).toBe("runtime");
    // the build arg docker-compose.yml passes keeps its name and empty default
    expect(chain("server")).toContainEqual({ op: "ARG", args: 'ENGINES=""' });
  });

  it("puts the browser and the engines beneath the per-commit app files, so a code change leaves them as they were", () => {
    for (const target of ["server", "cloud-home"]) {
      const steps = chain(target);
      const heavy = steps.flatMap((step, i) => (npmInstall(step) ? [i] : []));
      const app = steps.flatMap((step, i) => (step.op === "COPY" && !/--from=(?:edge|tunnel) /.test(step.args) ? [i] : []));
      // agent-browser + Chrome, then (Cloud home only) pnpm in the tools layer, then the engines, then the app files
      // (and the Cloud home's Caddyfile)
      expect(heavy, target).toHaveLength(target === "cloud-home" ? 3 : 2);
      const fromBuild = steps.flatMap((step, i) => (step.op === "COPY" && step.args.includes("--from=build") ? [i] : []));
      expect(fromBuild, target).toHaveLength(4);
      expect(Math.max(...heavy), target).toBeLessThan(Math.min(...app));
      // The Data engine's native tree (DuckDB, resvg) changes on a version bump,
      // not per commit, so it is copied before the per-commit app files.
      const native = steps.findIndex(step => step.op === "COPY" && step.args.includes("/dist-native/duckdb/"));
      expect(native, target).toBeGreaterThan(-1);
      expect(native, target).toBeLessThan(Math.min(...fromBuild.filter(i => i !== native)));
    }
  });

  it("leaves no npm or compile cache in a layer: each install removes its own in the same step", () => {
    const installs = shipped().filter(npmInstall);
    expect(installs.length).toBeGreaterThanOrEqual(3);
    for (const { args } of installs) {
      const cache = /--cache (\S+)/.exec(args)?.[1] ?? /\bHOME=(\S+) npm install\b/.exec(args)?.[1];
      expect(cache, args).toMatch(/^\/tmp\//);
      // Every `rm -rf` in the step counts: the Cloud home's tools layer clears apt's lists before its pnpm install.
      const removed = [...args.matchAll(/\brm -rf ([^;&|]+)/g)].flatMap((match) => match[1]!.trim().split(/\s+/));
      expect(removed, args).toEqual(expect.arrayContaining([cache, "/tmp/node-compile-cache"]));
    }
  });

  it("ships Caddy once, without its file capability, and the app files once, root's without a rewrite", () => {
    for (const { args } of shipped()) expect(args).not.toMatch(/\bch(own|mod) -R\b/);
    // modes are fixed where the files are built, in a stage that is not shipped
    const build = all.find(s => s.name === "build")!.steps.find(step => step.op === "RUN" && step.args.startsWith("pnpm build:server"))!;
    expect(build.args).toMatch(/ && chmod -R go-w dist dist-server skills$/);
    // a plain copy to a fresh inode drops the privileged-port capability and the 1001 owner
    expect(all.find(s => s.name === "edge")!.steps).toContainEqual({ op: "RUN", args: "cp /usr/bin/caddy /caddy" });
    const home = chain("cloud-home");
    expect(home.filter(step => step.args.includes("/usr/local/bin/caddy") && step.op === "COPY")).toEqual([
      { op: "COPY", args: "--from=edge /caddy /usr/local/bin/caddy" },
    ]);
    // pinned, so beneath the engines: an engine release does not re-pull it
    expect(home.findIndex(step => step.args.startsWith("--from=edge "))).toBeLessThan(home.findLastIndex(npmInstall));
    expect(home.filter(step => step.op === "RUN" && /\b(cp|mv)\b[^&]*caddy/.test(step.args))).toEqual([]);
    // The tunnel's connector: the release scripts/prepare-cloudflared.mjs pins and checks, once, beneath the engines.
    expect(all.find(s => s.name === "tunnel")!.steps.find(step => step.op === "RUN")!.args).toMatch(/^node \/stage\/prepare-cloudflared\.mjs --current --root \/stage /);
    expect(home.filter(step => step.args.includes("/usr/local/bin/cloudflared") && step.op === "COPY")).toEqual([
      { op: "COPY", args: "--from=tunnel /cloudflared /usr/local/bin/cloudflared" },
    ]);
    expect(home.findIndex(step => step.args.startsWith("--from=tunnel "))).toBeLessThan(home.findLastIndex(npmInstall));
    expect(home.filter(step => step.args.includes("--from=build")).map(step => step.args)).toEqual([
      "/src/dist-native/duckdb/target ./duckdb", "/src/dist-server ./dist-server", "/src/dist ./dist", "/src/skills ./skills",
    ].map(path => `--from=build ${path}`));
    expect(chain("server").filter(step => step.args.includes("--from=build")).every(step => step.args.startsWith("--from=build --chown=dmzbot:dmzbot "))).toBe(true);
  });

  it("scans the saved images for every throwaway build directory", () => {
    const scan = (workflow.jobs["build-and-smoke"].steps as { name?: string; run?: string }[])
      .find(step => step.name?.startsWith("Prove the image ships its files once"))!.run!;
    const cache = new RegExp(/cache = re\.compile\(r"(.*)"\)/.exec(scan)![1]);
    const removed = shipped().flatMap(step => [...step.args.matchAll(/\brm -rf ([^;&|]+)/g)].flatMap(match => match[1].trim().split(/\s+/)));
    const throwaway = [...new Set(removed.filter(path => path.startsWith("/tmp/")))].sort();
    expect(throwaway).toEqual(["/tmp/dmz-build-home", "/tmp/node-compile-cache", "/tmp/npm-cache", "/tmp/uv-install"]);
    for (const path of throwaway) expect(cache.test(`${path.slice(1)}/leftover`), path).toBe(true);
  });

  it("keeps each image's runtime contract", () => {
    const last = (steps: Step[], op: string) => steps.filter(step => step.op === op).at(-1)?.args;
    const server = chain("server");
    expect(last(server, "USER")).toBe("dmzbot");
    expect(last(server, "VOLUME")).toBe('["/data"]');
    expect(last(server, "CMD")).toBe('["node", "dist-server/server-launcher.js"]');
    // A container platform runs the image with no --init: the image is its own.
    expect(last(server, "ENTRYPOINT")).toBe('["/usr/bin/tini", "-s", "--"]');
    expect(chain("runtime").find(step => step.op === "RUN" && step.args.includes("apt-get install"))!.args).toMatch(/ tini /);
    expect(last(server, "HEALTHCHECK")).toContain("http://127.0.0.1:8799/api/health");
    const home = chain("cloud-home");
    expect(last(home, "USER")).toBe("root");
    expect(last(home, "VOLUME")).toBe('["/data"]');
    expect(last(home, "EXPOSE")).toBe("8080");
    expect(last(home, "CMD")).toBe('["node", "/app/dist-server/cloud-home-start.js"]');
    // A host that starts a Cloud home with a plain `docker run` gives it no init either.
    expect(last(home, "ENTRYPOINT")).toBe('["/usr/bin/tini", "-s", "--"]');
    expect(last(home, "HEALTHCHECK")).toContain("http://127.0.0.1:8080/api/health");
    expect(last(chain("runtime"), "ENV")).toMatch(/^AGENT_BROWSER_EXECUTABLE_PATH=\/opt\/dmzbot-browser\/chrome .*NODE_ENV=production$/);
  });

  it("hands the Cloud home's server every setting the image's ENV gives it", () => {
    // The root supervisor passes the server an allow-listed environment; a setting the image sets but the list drops is
    // lost silently (DMZ_DUCKDB_DIR was: the server then found neither the 1Password SDK nor DuckDB in /app/duckdb).
    const image: Record<string, string> = {};
    for (const step of chain("cloud-home").filter(step => step.op === "ENV")) {
      for (const [, name, value] of step.args.matchAll(/(?:^|\s)([A-Z][A-Z0-9_]*)=(\S*)/g)) image[name] = value;
    }
    expect(image.DMZ_DUCKDB_DIR).toBe("/app/duckdb");
    const contract = { DMZ_CLOUD_ROLE: "home", DMZ_CLOUD_MACHINE_ID: "3f9c2a4e-8b1d-4c6e-9a7f-2d5e8c1b0a93", DMZ_CLOUD_ADMIN_URL: "https://cloud.example.test",
      DMZ_PUBLIC_URL: "https://dmz-u-1a2b3c4d5e6f.fly.dev", DMZ_CLOUD_BOOTSTRAP_SECRET: "S".repeat(43) };
    const { server } = cloudHomeChildEnvironments(cloudHomeConfiguration(contract)!, { ...image, ...contract }, "/data");
    // The launcher sets HOME, the ports and the data folder itself; everything else must come through unchanged.
    for (const name of Object.keys(image)) expect(server, name).toHaveProperty(name);
    expect(server.DMZ_DUCKDB_DIR).toBe("/app/duckdb");
  });

  it("never runs a build step with HOME on the volume, so nothing lands in what a fresh volume starts with", () => {
    for (const target of ["server", "cloud-home"]) {
      const steps = chain(target);
      const home = steps.findIndex(step => step.op === "ENV" && /(^|\s)HOME=\/data\b/.test(step.args));
      expect(home, target).toBeGreaterThan(-1);
      expect(steps.slice(home).filter(step => step.op === "RUN"), target).toEqual([]);
    }
  });

  it.skipIf(process.platform === "win32")("keeps only agent-browser's native binary, and refuses when the command is not one", () => {
    const { args } = browserRun();
    const start = args.indexOf("native=");
    const end = args.indexOf("&& agent-browser --version", start);
    expect(start).toBeGreaterThan(args.indexOf("agent-browser install"));
    expect(end).toBeGreaterThan(start);
    const prune = args.slice(start, end);
    const run = (target: string, elf = true) => {
      const root = mkdtempSync(join(tmpdir(), "dmz-agent-browser-"));
      temporaryDirectories.push(root);
      const bin = join(root, "lib/node_modules/agent-browser/bin");
      mkdirSync(bin, { recursive: true });
      mkdirSync(join(root, "bin"));
      const names = ["agent-browser-darwin-arm64", "agent-browser-linux-arm64", "agent-browser-linux-musl-x64", "agent-browser-linux-x64", "agent-browser-win32-x64.exe", "agent-browser.js"];
      for (const name of names) writeFileSync(join(bin, name), name === "agent-browser-linux-x64" && elf ? "\x7fELF\x02\x01" : "#!/usr/bin/env node\n", { mode: 0o755 });
      symlinkSync(join(bin, target), join(root, "bin/agent-browser"));
      const result = spawnSync("sh", ["-c", prune], { env: { PATH: `${join(root, "bin")}:/usr/bin:/bin` }, encoding: "utf8" });
      return { status: result.status, left: readdirSync(bin).sort(), names };
    };
    expect(run("agent-browser-linux-x64")).toMatchObject({ status: 0, left: ["agent-browser-linux-x64", "agent-browser.js"] });
    // npm linking the JS wrapper instead must stop the build, not delete every native binary
    const wrapper = run("agent-browser.js");
    expect(wrapper.status).not.toBe(0);
    expect(wrapper.left).toEqual(wrapper.names);
    const script = run("agent-browser-linux-x64", false);
    expect(script.status).not.toBe(0);
    expect(script.left).toEqual(script.names);
  });

  it("can still build the server image for linux/arm64: the DuckDB tree and the browser follow the image's CPU", () => {
    // The JavaScript build runs once on the build host; only the native tree is per CPU, staged after it.
    const build = all.find(s => s.name === "build")!;
    expect(build.platform).toBe("$BUILDPLATFORM");
    const declared = build.steps.findIndex(step => step.op === "ARG" && step.args === "TARGETARCH");
    expect(declared).toBeGreaterThan(build.steps.findIndex(step => step.op === "RUN" && step.args.startsWith("pnpm build:server")));
    const stage = build.steps.find(step => step.op === "RUN" && step.args.includes("prepare-duckdb.mjs"))!;
    expect(build.steps.indexOf(stage)).toBeGreaterThan(declared);
    if (process.platform !== "win32") {
      for (const [targetArch, arch] of [["amd64", "x64"], ["arm64", "arm64"], ["", "x64"]]) {
        const root = mkdtempSync(join(tmpdir(), "dmz-duckdb-arch-"));
        temporaryDirectories.push(root);
        mkdirSync(join(root, "scripts"));
        // A stand-in for the staging script: it stages the CPU it is told to, and records which.
        writeFileSync(join(root, "scripts/prepare-duckdb.mjs"), 'import { mkdirSync, writeFileSync } from "node:fs"; const d = `dist-native/duckdb/linux-${process.env.DMZ_DUCKDB_ARCH}`; mkdirSync(d, { recursive: true }); writeFileSync(`${d}/arch`, process.env.DMZ_DUCKDB_ARCH);');
        const result = spawnSync("sh", ["-c", stage.args], { cwd: root, env: { PATH: process.env.PATH, TARGETARCH: targetArch }, encoding: "utf8" });
        expect(result.status, `${targetArch}: ${result.stderr}`).toBe(0);
        expect(readdirSync(join(root, "dist-native/duckdb")), targetArch).toEqual(["target"]);
        expect(readFileSync(join(root, "dist-native/duckdb/target/arch"), "utf8"), targetArch).toBe(arch);
      }
    }
    // Chrome for Testing has no Linux ARM64 build: an arm64 image takes Debian's Chromium at the same path.
    const runtime = chain("runtime");
    expect(runtime.slice(0, runtime.indexOf(browserRun()))).toContainEqual({ op: "ARG", args: "TARGETARCH" });
    expect(browserRun().args).toMatch(/if \[ "\$TARGETARCH" = arm64 \]; then .*apt-get install -y --no-install-recommends chromium .*ln -s \/usr\/lib\/chromium\/chromium \/opt\/dmzbot-browser\/chrome; +else .*agent-browser install .*; +fi/);
  });

  describe("publishing", () => {
    type Publish = { name?: string; id?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, string> };
    const steps = workflow.jobs.publish.steps as Publish[];
    const guard = steps.findIndex(step => step.id === "visibility");

    it("happens only when a release is published: no push, manual run or call publishes", () => {
      expect(Object.keys(workflow.on).sort()).toEqual(["pull_request", "release", "workflow_call", "workflow_dispatch"]);
      expect(workflow.on.release).toEqual({ types: ["published"] });
      expect(workflow.jobs.publish.if).toBe("github.event_name == 'release'");
      expect(workflow.jobs.publish.needs).toBe("build-and-smoke");
      expect(Object.keys(workflow.jobs).sort()).toEqual(["build-and-smoke", "publish"]);
      // Only the publish job may write packages.
      expect(workflow.permissions).toEqual({ contents: "read" });
      expect(workflow.jobs["build-and-smoke"].permissions).toBeUndefined();
    });

    it("builds the caller's pinned commit when release.yml calls it", () => {
      expect(workflow.on.workflow_call.inputs.ref).toMatchObject({ type: "string", required: true });
      const checkout = (workflow.jobs["build-and-smoke"].steps as Publish[]).find(step => step.uses?.startsWith("actions/checkout@"))!;
      expect(checkout.with!.ref).toBe("${{ inputs.ref || github.sha }}");
    });

    it("publishes linux/amd64 under the release's tag and its commit, and never as latest", () => {
      expect(steps.find(step => step.uses?.startsWith("docker/build-push-action@"))!.with!.platforms).toBe("linux/amd64");
      const meta = steps.find(step => step.id === "meta")!.with!;
      expect(meta.tags.trim().split("\n")).toEqual(["type=sha,format=long", "type=ref,event=tag"]);
      // type=ref,event=tag adds latest by itself unless told not to.
      expect(meta.flavor.trim()).toBe("latest=false");
    });

    it("reads the repository's visibility before anything else in the job, the registry login included", () => {
      expect(guard).toBe(0);
      expect(steps.findIndex(step => step.uses?.startsWith("docker/login-action@"))).toBeGreaterThan(guard);
      expect(steps[guard].env).toEqual({ GH_TOKEN: "${{ github.token }}" });
    });

    it.skipIf(process.platform === "win32").each([
      ["private", 'echo private', 0],
      ["public", 'echo public', 1],
      ["internal", 'echo internal', 1],
      ["empty", 'true', 1],
      ["unreadable", 'echo "HTTP 403" >&2; exit 1', 1],
      ["private, but the read failed", 'echo private; exit 1', 1],
    ])("lets the image out only of a private repository: %s", (_, gh, status) => {
      const root = mkdtempSync(join(tmpdir(), "dmz-visibility-"));
      temporaryDirectories.push(root);
      writeFileSync(join(root, "gh"), `#!/bin/sh\n[ "$1 $2" = "api repos/o/r" ] || exit 9\n${gh}\n`, { mode: 0o755 });
      const result = spawnSync("bash", ["-e", "-c", steps[guard].run!], { env: { PATH: `${root}:/usr/bin:/bin`, GITHUB_REPOSITORY: "o/r" }, encoding: "utf8" });
      expect(result.status, result.stdout + result.stderr).toBe(status);
      if (status) expect(result.stdout).toContain("::error::");
    });
  });

  it.skipIf(process.platform === "win32")("labels the published image with the data formats this commit reads and writes, outside the layers", () => {
    const steps = workflow.jobs.publish.steps as { id?: string; run?: string; with?: Record<string, string> }[];
    const format = steps.findIndex(step => step.id === "data-format");
    const metas = ["meta"].map(id => steps.findIndex(step => step.id === id));
    for (const meta of metas) {
      expect(meta).toBeGreaterThan(format);
      expect(steps[meta]!.with!.labels).toBe("${{ steps.data-format.outputs.labels }}");
    }
    expect(format).toBeGreaterThanOrEqual(0);
    expect(dockerfile).not.toContain("org.dmzbot.data-format");
    const root = mkdtempSync(join(tmpdir(), "dmz-data-format-labels-"));
    temporaryDirectories.push(root);
    const output = join(root, "output");
    writeFileSync(output, "");
    const result = spawnSync("bash", ["-e", "-c", steps[format]!.run!], { cwd: join(import.meta.dirname, ".."), env: { PATH: process.env.PATH, GITHUB_OUTPUT: output }, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(output, "utf8")).toBe(`labels<<EOF\norg.dmzbot.data-format.reads=${DATA_FORMAT.reads}\norg.dmzbot.data-format.writes=${DATA_FORMAT.writes}\nEOF\n`);
  });

  it("keys the browser and engine layers on the versions they install, so a release rebuilds them", () => {
    const runtime = all.find(s => s.name === "runtime")!.steps;
    const declared = runtime.findIndex(step => step.op === "ARG" && step.args.startsWith("CHROME_CACHE_TAG="));
    // declared after the apt step, so a Chrome release rebuilds only the browser layer
    expect(declared).toBeGreaterThan(runtime.findIndex(step => step.op === "RUN" && step.args.startsWith("apt-get update")));
    expect(declared).toBeLessThan(runtime.indexOf(browserRun()));
    expect(browserRun().args).toContain("${CHROME_CACHE_TAG");
    expect(runtime.findIndex(step => step.op === "ARG" && step.args.startsWith("CHROMIUM_CACHE_TAG="))).toBeLessThan(runtime.indexOf(browserRun()));
    expect(browserRun().args).toContain("${CHROMIUM_CACHE_TAG");
    const home = all.find(s => s.name === "cloud-home")!.steps;
    expect(home).toContainEqual({ op: "ARG", args: 'CLOUD_HOME_ENGINES="@anthropic-ai/claude-code @openai/codex"' });
    // the engines' install, not the tools layer's pinned pnpm beneath it
    const engines = home.find(step => npmInstall(step) && step.args.includes("$CLOUD_HOME_ENGINES"));
    expect(engines?.args).toContain("${ENGINES_CACHE_TAG");
  });

  it.skipIf(process.platform === "win32")("installs the engines once more when one does not start, and fails the build when it still does not", () => {
    const engines = all.find(s => s.name === "cloud-home")!.steps.find(step => npmInstall(step) && step.args.includes("$CLOUD_HOME_ENGINES"))!;
    // `broken` lists what each install leaves out: one line per npm run, read in turn.
    const run = (broken: string[], packages = "@anthropic-ai/claude-code@2.1.291 @openai/codex@0.160.1") => {
      const root = mkdtempSync(join(tmpdir(), "dmz-engines-"));
      temporaryDirectories.push(root);
      writeFileSync(join(root, "plan"), broken.join("\n") + "\n");
      writeFileSync(join(root, "npm"), `#!/bin/sh\necho "$*" >> "${root}/npm.log"\nsed -n "$(wc -l < "${root}/npm.log")p" "${root}/plan" > "${root}/broken"\n`, { mode: 0o755 });
      for (const cli of ["claude", "codex"]) {
        writeFileSync(join(root, cli), `#!/bin/sh\ngrep -qx ${cli} "${root}/broken" && { echo "Missing optional dependency" >&2; exit 1; }\necho ${cli} 1.0\n`, { mode: 0o755 });
      }
      const result = spawnSync("sh", ["-c", engines.args], {
        env: { PATH: `${root}:/usr/bin:/bin`, CLOUD_HOME_ENGINES: packages, ENGINES_CACHE_TAG: "" }, encoding: "utf8",
      });
      const installs = readFileSync(join(root, "npm.log"), "utf8").trim().split("\n");
      return { status: result.status, installs: installs.length, stderr: result.stderr };
    };
    expect(run([""])).toMatchObject({ status: 0, installs: 1 });
    // npm leaving out Codex's platform package the first time: a second install puts it in
    expect(run(["codex", ""])).toMatchObject({ status: 0, installs: 2 });
    const stillBroken = run(["codex", "codex"]);
    expect(stillBroken).toMatchObject({ installs: 2 });
    expect(stillBroken.status).not.toBe(0);
    expect(stillBroken.stderr).toContain("@openai/codex@0.160.1 installed, but codex does not start");
    // names without versions, as the default build argument has them
    expect(run(["claude", "claude"], "@anthropic-ai/claude-code @openai/codex").status).not.toBe(0);
  });

  it.skipIf(!jq)("resolves the current Chrome release, and keys on the date when a lookup fails", () => {
    const keys = (workflow.jobs.publish.steps as { id?: string; run?: string; env?: Record<string, string> }[]).find(step => step.id === "keys")!;
    const resolve = (ok: boolean) => {
      const root = mkdtempSync(join(tmpdir(), "dmz-docker-keys-"));
      temporaryDirectories.push(root);
      const fake = (name: string, body: string) => writeFileSync(join(root, name), `#!/bin/sh\n${ok ? body : "exit 1"}\n`, { mode: 0o755 });
      fake("curl", `echo '{"channels":{"Stable":{"version":"154.0.8037.92","downloads":{}}}}'`);
      const output = join(root, "output");
      writeFileSync(output, "");
      const result = spawnSync("bash", ["-e", "-c", keys.run!], {
        env: { ...keys.env, PATH: `${root}:${dirname(jq)}:/usr/bin:/bin`, GITHUB_OUTPUT: output }, encoding: "utf8",
      });
      expect(result.status, result.stderr).toBe(0);
      return Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
    };
    expect(resolve(true)).toEqual({ chrome: "154.0.8037.92" });
    const today = `date-${new Date().toISOString().slice(0, 10)}`;
    expect(resolve(false)).toEqual({ chrome: today });
  });

  // An init collects browser processes whose parents exit, and Chrome gets the
  // shared memory DmzBot's desktop containers give it.
  it("runs every compose service of the server image with an init and Chrome's shared memory", () => {
    for (const file of ["../compose.yaml", "../deploy/docker-compose.yml", "../deploy/podman/compose.yaml"]) {
      const service = parse(readFileSync(new URL(file, import.meta.url), "utf8")).services.dmz;
      expect(service.init, file).toBe(true);
      expect(service.shm_size, file).toBe("512m");
    }
  });

  // docker.yml never ran in this repository until the first release, which stopped at `required variable DMZ_IMAGE is
  // missing a value`: the tenant stack's .env must give every variable deploy/docker-compose.yml requires.
  it("runs the tenant stack on the image it just built, with every variable the compose file requires", () => {
    const step = workflow.jobs["build-and-smoke"].steps.find((s: { name?: string }) => s.name?.startsWith("Run the tenant stack"));
    const written = /printf '([^']*)' > deploy\/\.env/.exec(step.run)![1]!;
    const env = Object.fromEntries(written.split("\\n").filter(Boolean).map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
    const compose = readFileSync(new URL("../deploy/docker-compose.yml", import.meta.url), "utf8");
    const required = [...compose.matchAll(/\$\{(\w+):\?/g)].map((m) => m[1]!);
    expect(required).toContain("DMZ_IMAGE");
    for (const name of required) expect(env[name], name).toBeTruthy();
    expect(env.DMZ_IMAGE).toBe("dmzbot:ci");
    expect(step.run).not.toContain(":latest");
  });

  // E6 (2026-12-12-09, Q319): deploy/docker-compose.yml runs in server mode, where pairing is off. The step proves what a
  // stranger sees through Caddy; a real session, authenticated SSE and the __Host- cookie are the VM e2e's (Tarefa 8).
  it("runs the tenant stack in server mode and proves it without pairing", () => {
    const step = workflow.jobs["build-and-smoke"].steps.find((s: { name?: string }) => s.name?.startsWith("Run the tenant stack"));
    for (const gone of ["pair-cli", "/api/auth/pair", "-b \"$jar\"", "/api/events", "/api/webhooks"]) expect(step.run, gone).not.toContain(gone);
    for (const kept of [
      "/.well-known/dmzbot/environment", // the descriptor is public
      "grep -q '^{\"ok\":true}$' <<<\"$(body $H/api/health)\"", // through Caddy a request is remote: the probe says only ok
      "/configurar", // the owner's setup page is served
      "test \"$(code http://localhost/)\" = 308", // HTTP redirects to HTTPS
      "/hooks/wh_nope", // hooks reach the receiver without a session
    ]) expect(step.run, kept).toContain(kept);
    expect(step.run).toMatch(/case "\$\(code \$H\/api\/bots\)" in 401 \| 403\)/);
  });

  // 2026-12-12-09, Task 3: the stack runs the VM's own Caddy (deploy/caddy/Dockerfile) on the Caddyfile the installer
  // writes, from the one template and the same function, so CI proves the template with the WAF and the limit loaded.
  it("runs the tenant stack on the VM's Caddy and the Caddyfile written from the template", () => {
    const step = workflow.jobs["build-and-smoke"].steps.find((s: { name?: string }) => s.name?.startsWith("Run the tenant stack"));
    expect(step.run).toContain("docker build -q -t dmzbot-caddy:ci deploy/caddy");
    expect(step.run).toMatch(/printf '[^']*CADDY_IMAGE=dmzbot-caddy:ci[^']*' > deploy\/\.env/);
    expect(step.run).toContain(". deploy/lib/caddyfile.sh && caddyfile_write deploy/caddy/Caddyfile.template");
    expect(step.run).toContain(" deploy/Caddyfile");
    expect(step.run).toContain("grep -qi '^strict-transport-security: max-age=31536000'");
    expect(step.run.indexOf("docker build -q -t dmzbot-caddy:ci")).toBeLessThan(step.run.indexOf("docker compose -f deploy/docker-compose.yml up"));
  });

  // Caddy in the server's network (network_mode: service:dmz) stayed in the old, dead one whenever the server's
  // container restarted alone, and HTTPS was refused while both looked healthy. It reaches the server over sockets in
  // a volume both mount instead, and the Caddyfile names the paths the server listens on.
  it("adds no mount with the bots' sandbox: its settings never reach the edge sockets", () => {
    const box = parse(readFileSync(new URL("../deploy/box/compose.box.yaml", import.meta.url), "utf8"));
    for (const [name, service] of Object.entries(box.services as Record<string, Record<string, unknown>>)) expect(service.volumes, name).toBeUndefined();
    expect(box.volumes).toBeUndefined();
  });

  it("runs Caddy in its own container, reaching the server's sockets, never in the server's network", () => {
    for (const [file, caddyfile] of [["../compose.yaml", "../deploy/local/Caddyfile"], ["../deploy/docker-compose.yml", "../deploy/caddy/Caddyfile.template"]]) {
      const { services, volumes } = parse(readFileSync(new URL(file, import.meta.url), "utf8"));
      expect(services.caddy.network_mode, file).toBeUndefined();
      expect(services.dmz.ports, file).toBeUndefined();
      expect(services.caddy.ports.length, file).toBeGreaterThan(0);
      expect(services.dmz.volumes, file).toContain("edge:/run/dmzbot");
      expect(services.caddy.volumes, file).toContain("edge:/run/dmzbot");
      expect(volumes.edge.driver_opts.type, file).toBe("tmpfs");
      // The sockets are open to every user (server/edge-socket.ts), so only the server and Caddy may mount their volume.
      const mounting = Object.entries(services as Record<string, { volumes?: string[] }>).filter(([, service]) => service.volumes?.some((volume) => volume.startsWith("edge:"))).map(([name]) => name);
      expect(mounting.sort(), file).toEqual(["caddy", "dmz"]);
      const { DMZ_TUNNEL_SOCKET: api, DMZ_WEBHOOK_SOCKET: hooks } = services.dmz.environment;
      expect([api, hooks], file).toEqual(["/run/dmzbot/http.sock", "/run/dmzbot/hooks.sock"]);
      // The local Caddyfile proxies the API twice: once for the trusted TLS terminator, once for everyone else.
      const proxied = [...new Set([...readFileSync(new URL(caddyfile, import.meta.url), "utf8").matchAll(/reverse_proxy (\S+)/g)].map((m) => m[1]))];
      expect(proxied.sort(), caddyfile).toEqual([`unix/${hooks}`, `unix/${api}`].sort());
    }
  });
});

// The VM's own Caddy (2026-12-12-09, Task 2): the WAF and the rate limit built from a checked-in module, on images
// pinned by digest, run by a user that is not root.
describe("the Caddy image of a company's VM", () => {
  const caddyFile = (name: string) => readFileSync(new URL(`../deploy/caddy/${name}`, import.meta.url), "utf8");
  const caddyStages = () => stages(caddyFile("Dockerfile"));
  const finalStage = () => caddyStages().at(-1)!;
  const runs = (stage: Stage) => stage.steps.filter((step) => step.op === "RUN").map((step) => step.args);
  const APPROVED = {
    "github.com/caddyserver/caddy/v2": "v2.11.9",
    "github.com/corazawaf/coraza-caddy/v2": "v2.7.0",
    "github.com/mholt/caddy-ratelimit": "v0.1.1-0.20260612195517-5625512f24f6",
    "github.com/corazawaf/coraza/v3": "v3.8.1",
    "github.com/corazawaf/coraza-coreruleset/crs/v4": "v4.30.0",
  };

  it("builds on the approved Caddy images, each pinned by its linux/amd64 digest", () => {
    const froms = caddyStages().map((stage) => stage.from);
    expect(froms).toEqual([
      "caddy:2.11.9-builder@sha256:69a8293c8033dcb916b134efb57d0092ebc9f6aa1535d2dda8bda4e1f3eef003",
      "caddy:2.11.9@sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424",
    ]);
  });

  it("compiles the checked-in module read-only, with the approved versions and their checksums", () => {
    const goMod = caddyFile("go.mod");
    const goSum = caddyFile("go.sum");
    const required = new Map([...goMod.matchAll(/^\s*(\S+) (v\S+)(?: \/\/ indirect)?$/gm)].map((m) => [m[1]!, m[2]!]));
    for (const [module, version] of Object.entries(APPROVED)) {
      expect([module, required.get(module)]).toEqual([module, version]);
      expect(goSum, `${module} ${version}`).toMatch(new RegExp(`^${module.replaceAll(".", "\\.")} ${version} h1:`, "m"));
      expect(goSum, `${module} ${version}/go.mod`).toMatch(new RegExp(`^${module.replaceAll(".", "\\.")} ${version}/go.mod h1:`, "m"));
    }
    expect([...caddyFile("main.go").matchAll(/^\s*(?:\w+ |_ )?"([^"]+)"$/gm)].map((m) => m[1]).sort()).toEqual([
      "github.com/caddyserver/caddy/v2/cmd", "github.com/caddyserver/caddy/v2/modules/standard",
      "github.com/corazawaf/coraza-caddy/v2", "github.com/mholt/caddy-ratelimit", "time/tzdata",
    ]);
    const [build] = caddyStages();
    expect(build!.steps).toContainEqual({ op: "COPY", args: "go.mod go.sum main.go ./" });
    expect(build!.steps.filter((step) => step.op === "ENV").map((step) => step.args).join(" ")).toMatch(/\bGOTOOLCHAIN=local\b/);
    const compile = runs(build!).filter((args) => /\bgo build\b/.test(args));
    expect(compile).toHaveLength(1);
    expect(compile[0]).toMatch(/-mod=readonly/);
    expect(compile[0]).toMatch(/-trimpath/);
    // Nothing re-resolves a module: the checked-in go.sum is the only source of each one's checksum.
    expect(runs(build!).filter((args) => /\bgo (get|mod)\b|\bxcaddy build\b/.test(args))).toEqual([]);
  });

  it("refuses to finish an image whose Caddy lacks the WAF or the rate limit", () => {
    const listing = runs(finalStage()).find((args) => args.includes("caddy list-modules"));
    expect(listing).toMatch(/grep -qx http\.handlers\.waf/);
    expect(listing).toMatch(/grep -qx http\.handlers\.rate_limit/);
  });

  it("runs Caddy as a user that is not root, binding 80 and 443 by capability alone", () => {
    const steps = finalStage().steps;
    const [build] = caddyStages();
    expect(steps).toContainEqual({ op: "COPY", args: `--from=${build!.name} /usr/bin/caddy /usr/bin/caddy` });
    expect(runs(finalStage()).some((args) => args.includes("setcap cap_net_bind_service=+ep /usr/bin/caddy"))).toBe(true);
    const user = steps.filter((step) => step.op === "USER").at(-1)?.args;
    expect(user).toBeDefined();
    expect(["root", "0", "0:0", "root:root"]).not.toContain(user);
    expect(runs(finalStage()).some((args) => new RegExp(`chown[^&]*${user!.split(":")[0]}[^&]*/data[^&]*/config`).test(args))).toBe(true);
    // Nothing installed at build time without a pinned version.
    expect(runs(finalStage()).filter((args) => /\bapk (add|upgrade)\b/.test(args))).toEqual([]);
  });
});
