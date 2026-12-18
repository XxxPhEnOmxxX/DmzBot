import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { DATA_FORMAT } from "../server/data-format.ts";

// The published image: the self-hosted server (the default target). A pull
// downloads every layer whose digest changed, and a layer's digest changes when
// anything beneath it does.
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
const shipped = () => all.filter(s => s.name !== "build").flatMap(s => s.steps);
const npmInstall = (step: Step) => step.op === "RUN" && /\bnpm install\b/.test(step.args);
const browserRun = () => chain("runtime").find(step => step.op === "RUN" && step.args.includes("agent-browser install"))!;
// The keys step parses Chrome for Testing's JSON with jq, as on GitHub's runners.
const jq = process.platform === "win32" ? "" : spawnSync("sh", ["-c", "command -v jq"], { encoding: "utf8" }).stdout.trim();

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("container images", () => {
  it("gives the self-hosted server the bots' sandbox and says it is a server", () => {
    const server = chain("server");
    expect(server.some((step) => step.op === "RUN" && /apt-get install[^&]*\bbubblewrap\b[^&]*\bsocat\b/.test(step.args) && step.args.includes("bwrap --version") && step.args.includes("perl -e"))).toBe(true);
    expect(server.filter((step) => step.op === "ENV").some((step) => /\bDMZ_SERVER_IMAGE=1\b/.test(step.args))).toBe(true);
    // Not DMZ_IMAGE, which an install's .env uses for the image's name and `env_file: .env` would put over the marker.
    expect(server.filter((step) => step.op === "ENV").some((step) => /\bDMZ_IMAGE=/.test(step.args))).toBe(false);
  });

  // 2026-12-12-09 (A7, Task 4): node:24-bookworm-slim and Caddy's images are kept current by Renovate, once the person
  // installs its app.
  it("has Renovate watch the base of each image the VM runs", () => {
    const renovate = JSON.parse(readFileSync(new URL("../renovate.json", import.meta.url), "utf8"));
    expect(renovate.enabledManagers).toContain("dockerfile");
    expect(renovate.dockerfile.includePaths).toEqual(expect.arrayContaining(["Dockerfile", "deploy/caddy/**"]));
    expect(renovate.extends).toContain("docker:pinDigests");
    expect(all.filter((stage) => !all.some((other) => other.name === stage.from)).map((stage) => stage.from)).toEqual(["node:24-bookworm-slim", "node:24-bookworm-slim"]);
  });

  it("keeps the self-hosted server the default target", () => {
    expect(all.at(-1)!.name).toBe("server");
    expect(all.find(s => s.name === "server")!.from).toBe("runtime");
    // the build arg docker-compose.yml passes keeps its name and empty default
    expect(chain("server")).toContainEqual({ op: "ARG", args: 'ENGINES=""' });
  });

  it("puts the browser and the engines beneath the per-commit app files, so a code change leaves them as they were", () => {
    for (const target of ["server"]) {
      const steps = chain(target);
      const heavy = steps.flatMap((step, i) => (npmInstall(step) ? [i] : []));
      const app = steps.flatMap((step, i) => (step.op === "COPY" ? [i] : []));
      // agent-browser + Chrome, then the engines, then the app files
      expect(heavy, target).toHaveLength(2);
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
    expect(installs.length).toBeGreaterThanOrEqual(2);
    for (const { args } of installs) {
      const cache = /--cache (\S+)/.exec(args)?.[1] ?? /\bHOME=(\S+) npm install\b/.exec(args)?.[1];
      expect(cache, args).toMatch(/^\/tmp\//);
      // Every `rm -rf` in the step counts.
      const removed = [...args.matchAll(/\brm -rf ([^;&|]+)/g)].flatMap((match) => match[1]!.trim().split(/\s+/));
      expect(removed, args).toEqual(expect.arrayContaining([cache, "/tmp/node-compile-cache"]));
    }
  });

  it("ships the app files once, without a rewrite", () => {
    for (const { args } of shipped()) expect(args).not.toMatch(/\bch(own|mod) -R\b/);
    // modes are fixed where the files are built, in a stage that is not shipped
    const build = all.find(s => s.name === "build")!.steps.find(step => step.op === "RUN" && step.args.startsWith("pnpm build:server"))!;
    expect(build.args).toMatch(/ && chmod -R go-w dist dist-server skills$/);
    expect(chain("server").filter(step => step.args.includes("--from=build")).every(step => step.args.startsWith("--from=build --chown=dmzbot:dmzbot "))).toBe(true);
  });

  it("scans the saved images for every throwaway build directory", () => {
    const scan = (workflow.jobs["build-and-smoke"].steps as { name?: string; run?: string }[])
      .find(step => step.name?.startsWith("Prove the image ships its files once"))!.run!;
    const cache = new RegExp(/cache = re\.compile\(r"(.*)"\)/.exec(scan)![1]);
    const removed = shipped().flatMap(step => [...step.args.matchAll(/\brm -rf ([^;&|]+)/g)].flatMap(match => match[1].trim().split(/\s+/)));
    const throwaway = [...new Set(removed.filter(path => path.startsWith("/tmp/")))].sort();
    expect(throwaway).toEqual(["/tmp/dmz-build-home", "/tmp/node-compile-cache", "/tmp/npm-cache"]);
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
    expect(last(chain("runtime"), "ENV")).toMatch(/^AGENT_BROWSER_EXECUTABLE_PATH=\/opt\/dmzbot-browser\/chrome .*NODE_ENV=production$/);
  });

  // 2026-12-12-09 (Q235, E16, Task 6): the container is healthy when the server answers its edge as Caddy reaches it,
  // through the socket, with {"ok":true} and nothing else; over loopback it says something else. Node asks: no new
  // package in the image, and never HEAD.
  describe("the server's health check", () => {
    const healthcheck = () => chain("server").filter(step => step.op === "HEALTHCHECK").at(-1)!.args;
    const command = () => /\bCMD (.*)$/s.exec(healthcheck())![1]!;

    it("asks the edge's socket with node, never curl and never HEAD", () => {
      expect(healthcheck()).toMatch(/^--interval=30s --timeout=5s --start-period=20s --retries=3\s+CMD node -e '/);
      expect(command()).toContain("/run/dmzbot/http.sock");
      expect(command()).toContain("process.env.DMZ_TUNNEL_SOCKET");
      expect(command()).not.toMatch(/\bcurl\b|\bwget\b|HEAD|127\.0\.0\.1|8799/);
    });

    type Answer = { status: number; body: string } | "hang" | "none";
    async function check(answer: Answer) {
      const root = mkdtempSync(join(tmpdir(), "dmz-healthcheck-"));
      temporaryDirectories.push(root);
      const socket = join(root, "http.sock");
      const seen: string[] = [];
      const server = createServer((req, res) => {
        seen.push(`${req.method} ${req.url}`);
        if (answer === "hang" || answer === "none") return;
        res.writeHead(answer.status, { "content-type": "application/json" }).end(answer.body);
      });
      if (answer !== "none") await new Promise<void>((done) => server.listen(socket, done));
      try {
        const started = Date.now();
        const child = spawn("sh", ["-c", command()], { env: { PATH: process.env.PATH!, DMZ_TUNNEL_SOCKET: socket }, stdio: "ignore" });
        const status = await new Promise<number | null>((done) => child.on("exit", done));
        return { status, seen, seconds: (Date.now() - started) / 1000 };
      } finally {
        server.closeAllConnections();
        if (answer !== "none") await new Promise((done) => server.close(done));
      }
    }

    it.skipIf(process.platform === "win32")("is healthy only when the edge's socket answers GET /api/health with exactly {\"ok\":true}", async () => {
      const healthy = await check({ status: 200, body: '{"ok":true}' });
      expect(healthy.status).toBe(0);
      expect(healthy.seen).toEqual(["GET /api/health"]);
      for (const answer of [
        { status: 200, body: '{"app":"dmzbot","pid":7}' },
        { status: 200, body: '{"ok":true}x' },
        { status: 200, body: '{"ok":false}' },
        { status: 503, body: '{"ok":true}' },
        "none",
      ] as Answer[]) expect((await check(answer)).status, JSON.stringify(answer)).toBe(1);
    });

    it.skipIf(process.platform === "win32")("gives up on a server that never answers before Docker's own timeout", async () => {
      const hung = await check("hang");
      expect(hung.status).toBe(1);
      expect(hung.seconds).toBeLessThan(5);
    });
  });

  it("never runs a build step with HOME on the volume, so nothing lands in what a fresh volume starts with", () => {
    for (const target of ["server"]) {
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
    const at = (find: (step: Publish) => boolean | undefined) => steps.findIndex((step) => find(step));
    const uses = (action: string) => steps.filter((step) => step.uses?.startsWith(`${action}@`));
    const guards = () => steps.map((step, index) => ({ step, index })).filter(({ step }) => step.run?.includes("scripts/ghcr-private.sh"));
    const pushes = () => uses("docker/build-push-action");
    const signing = () => at((step) => step.run?.includes("cosign sign ") === true);

    it("happens only when a release is published: no push, manual run or call publishes", () => {
      expect(Object.keys(workflow.on).sort()).toEqual(["pull_request", "release", "workflow_call", "workflow_dispatch"]);
      expect(workflow.on.release).toEqual({ types: ["published"] });
      expect(workflow.jobs.publish.if).toBe("github.event_name == 'release'");
      expect(workflow.jobs.publish.needs).toBe("build-and-smoke");
      expect(Object.keys(workflow.jobs).sort()).toEqual(["build-and-smoke", "publish"]);
      // Only the publish job may write packages, and only it may ask GitHub for the identity cosign signs with.
      expect(workflow.permissions).toEqual({ contents: "read" });
      expect(workflow.jobs["build-and-smoke"].permissions).toBeUndefined();
      expect(workflow.jobs.publish.permissions).toEqual({ contents: "read", packages: "write", "id-token": "write" });
      // The job's token, which can write packages, stays out of the checkout's .git/config.
      const checkout = (workflow.jobs.publish.steps as Publish[]).find((step) => step.uses?.startsWith("actions/checkout@"))!;
      expect(checkout.with).toEqual({ "persist-credentials": false });
    });

    it("builds the caller's pinned commit when release.yml calls it", () => {
      expect(workflow.on.workflow_call.inputs.ref).toMatchObject({ type: "string", required: true });
      const checkout = (workflow.jobs["build-and-smoke"].steps as Publish[]).find(step => step.uses?.startsWith("actions/checkout@"))!;
      expect(checkout.with!.ref).toBe("${{ inputs.ref || github.sha }}");
    });

    // E13 (b): the repository is public, the images are not.
    it("no longer asks whether the repository is private", () => {
      expect(steps.some((step) => step.id === "visibility" || step.run?.includes(".visibility"))).toBe(false);
    });

    it("publishes the server and its edge for linux/amd64, under the release's tag and its commit, never as latest", () => {
      expect(pushes().map((step) => step.with!.context)).toEqual([".", "deploy/caddy"]);
      for (const push of pushes()) {
        expect(push.with!.platforms).toBe("linux/amd64");
        expect(push.with!.push).toBe(true);
        expect(push.id).toMatch(/^\w+$/);
      }
      const metas = steps.filter((step) => step.uses?.startsWith("docker/metadata-action@"));
      expect(metas.map((step) => step.with!.images)).toEqual(["ghcr.io/${{ github.repository }}", "ghcr.io/${{ github.repository }}-caddy"]);
      for (const meta of metas) {
        expect(meta.with!.tags.trim().split("\n").map((tag) => tag.trim())).toEqual(["type=sha,format=long", "type=ref,event=tag"]);
        // type=ref,event=tag adds latest by itself unless told not to.
        expect(meta.with!.flavor.trim()).toBe("latest=false");
      }
      expect(pushes().map((step) => step.with!.tags)).toEqual(metas.map((step) => `\${{ steps.${step.id}.outputs.tags }}`));
      // The edge's layers keep a cache of their own.
      expect(pushes()[1]!.with!["cache-from"]).toBe("type=gha,scope=caddy");
      expect(pushes()[1]!.with!["cache-to"]).toBe("type=gha,scope=caddy,mode=max");
    });

    it("refuses a public package before it signs in to GHCR, and again after the push, before anything is signed", () => {
      const [before, after] = guards();
      expect(guards()).toHaveLength(2);
      expect(before!.index).toBeLessThan(at((step) => step.uses?.startsWith("docker/login-action@")));
      expect(after!.index).toBeGreaterThan(at((step) => step === pushes()[1]));
      expect(after!.index).toBeLessThan(signing());
      for (const { step } of guards()) {
        expect(step.env).toEqual({ GH_TOKEN: "${{ github.token }}" });
        expect(step.run).toContain('"ghcr.io/${GITHUB_REPOSITORY,,}" "ghcr.io/${GITHUB_REPOSITORY,,}-caddy"');
      }
    });

    it("describes each pushed digest with an SBOM, and scans it, failing on a critical vulnerability that has a fix", () => {
      const sboms = uses("anchore/sbom-action");
      const scans = uses("anchore/scan-action");
      expect(sboms).toHaveLength(2);
      expect(scans).toHaveLength(2);
      for (const [index, push] of pushes().entries()) {
        const sbom = sboms[index]!.with!;
        expect(sbom.image).toBe(`\${{ steps.names.outputs.${push.id} }}@\${{ steps.${push.id}.outputs.digest }}`);
        expect(sbom).toMatchObject({ format: "spdx-json", "upload-artifact": false, "upload-release-assets": false, "registry-username": "${{ github.actor }}", "registry-password": "${{ github.token }}" });
        expect(sbom["output-file"]).toBe(`${push.id}.spdx.json`);
        expect(scans[index]!.with).toEqual({ sbom: `${push.id}.spdx.json`, "fail-build": true, "severity-cutoff": "critical", "only-fixed": true, "output-format": "table" });
      }
      for (const step of [...sboms, ...scans]) expect(at((s) => s === step)).toBeLessThan(signing());
    });

    it("signs each digest keyless with the approved cosign, and attaches its SBOM as an attestation", () => {
      const installer = uses("sigstore/cosign-installer");
      expect(installer.map((step) => step.uses)).toEqual(["sigstore/cosign-installer@881c63bd87e38389154debd8331404ce7ca8a3ab"]);
      expect(installer[0]!.with).toEqual({ "cosign-release": "v3.1.6" });
      expect(at((step) => step === installer[0])).toBeLessThan(signing());
      const sign = steps[signing()]!;
      for (const push of pushes()) {
        const ref = `"\${{ steps.names.outputs.${push.id} }}@\${{ steps.${push.id}.outputs.digest }}"`;
        expect(sign.run).toContain(`cosign sign --yes ${ref}`);
        expect(sign.run).toContain(`cosign attest --yes --type spdxjson --predicate ${push.id}.spdx.json ${ref}`);
      }
      expect(sign.run).not.toMatch(/--key\b|COSIGN_PASSWORD|:latest/);
    });

    it("names each image once, in lower case, as GHCR takes it", () => {
      const names = steps.find((step) => step.id === "names")!;
      expect(names.run).toContain('echo "dmz=ghcr.io/${GITHUB_REPOSITORY,,}"');
      expect(names.run).toContain('echo "caddy=ghcr.io/${GITHUB_REPOSITORY,,}-caddy"');
      expect(pushes().map((step) => step.id)).toEqual(["dmz", "caddy"]);
    });
  });

  // The guard of docker.yml's publish job (E13): GHCR tells a stranger nothing about a private package, and hands an
  // anonymous pull token for a public one. A package the workflow cannot read is one it would create on the push, with
  // a visibility nobody chose, so that is refused too.
  describe.skipIf(process.platform === "win32")("the private-package guard", () => {
    const GUARD = join(import.meta.dirname, "ghcr-private.sh");
    const CURL = `#!/bin/bash
printf '%s\\n' "$*" >> "$FAKE_LOG"
config="" url="" format=""
while [ $# -gt 0 ]; do
  case $1 in -K) [ "$2" = - ] || exit 64; config=$(cat); shift 2 ;; -w) format=$2; shift 2 ;; -o|--max-time) shift 2 ;; -*) shift ;; *) url=$1; shift ;; esac
done
[ "\${FAKE_DOWN:-}" = 1 ] && exit 7
case $url in
  https://ghcr.io/token\\?scope=repository:*:pull)
    repo=\${url#*repository:}; repo=\${repo%:pull}
    if [ -z "$config" ]; then
      if [ -n "\${FAKE_ANON_ANSWER:-}" ]; then echo "$FAKE_ANON_ANSWER"; exit 0; fi
      case " $FAKE_PUBLIC " in *" $repo "*) echo '{"token":"anonymous"}' ;; *) echo '{"errors":[{"code":"DENIED","message":"requested access to the resource is denied"}]}' ;; esac
    elif [ "$config" = 'user = "ci-bot:fake-gh-token"' ]; then
      case " $FAKE_NO_ACCESS " in *" $repo "*) echo '{"errors":[{"code":"DENIED"}]}' ;; *) echo '{"token":"registry-token"}' ;; esac
    else exit 65; fi ;;
  https://ghcr.io/v2/*/tags/list)
    [ "$config" = 'header = "Authorization: Bearer registry-token"' ] || exit 66
    repo=\${url#https://ghcr.io/v2/}; repo=\${repo%/tags/list}
    case " $FAKE_MISSING " in *" $repo "*) code=404 ;; *) code=200 ;; esac
    [ "$format" = '%{http_code}' ] && printf %s "$code" ;;
  *) exit 64 ;;
esac
`;
    const IMAGES = ["ghcr.io/o/repo", "ghcr.io/o/repo-caddy"];
    function guard(env: Record<string, string>, images = IMAGES) {
      const root = mkdtempSync(join(tmpdir(), "dmz-ghcr-private-"));
      temporaryDirectories.push(root);
      writeFileSync(join(root, "curl"), CURL, { mode: 0o755 });
      const log = join(root, "log");
      writeFileSync(log, "");
      const result = spawnSync("bash", [GUARD, ...images], {
        env: { PATH: `${root}:${process.env.PATH}`, FAKE_LOG: log, GH_TOKEN: "fake-gh-token", GITHUB_ACTOR: "ci-bot", FAKE_PUBLIC: "", FAKE_NO_ACCESS: "", FAKE_MISSING: "", ...env },
        encoding: "utf8",
      });
      return { ...result, calls: readFileSync(log, "utf8") };
    }

    it("lets the images out when GHCR refuses a stranger both packages and this workflow reads them", () => {
      const result = guard({});
      expect(result.status, result.stdout + result.stderr).toBe(0);
    });

    it.each([
      ["the server's package is public", { FAKE_PUBLIC: "o/repo" }, /public/],
      ["the edge's package is public", { FAKE_PUBLIC: "o/repo-caddy" }, /public/],
      ["the package does not exist yet", { FAKE_MISSING: "o/repo-caddy" }, /does not exist yet|no access/],
      ["this repository has no access to it", { FAKE_NO_ACCESS: "o/repo" }, /does not exist yet|no access/],
      ["GHCR cannot be reached", { FAKE_DOWN: "1" }, /ghcr\.io/],
      ["GHCR answers something else", { FAKE_ANON_ANSWER: "<html>busy</html>" }, /ghcr\.io/],
    ])("refuses when %s", (_, env, says) => {
      const result = guard(env);
      expect(result.status).not.toBe(0);
      expect(result.stdout).toMatch(/::error::/);
      expect(result.stdout).toMatch(says);
    });

    it("asks about the package in lower case, whatever the repository's own case", () => {
      const result = guard({}, ["ghcr.io/Owner/Repo"]);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.calls).toContain("repository:owner/repo:pull");
      expect(result.calls).not.toMatch(/Owner|Repo/);
    });

    it("never puts the workflow's token, or the registry's, in a process's arguments", () => {
      const result = guard({});
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.calls).toContain("tags/list");
      expect(result.calls).not.toMatch(/fake-gh-token|registry-token/);
    });

    it.each([[[]], [["docker.io/o/repo"]]])("refuses to run without a GHCR image: %j", (images) => {
      expect(guard({}, images).status).not.toBe(0);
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

  // 2026-12-12-09 (Q235, E7, E16, Task 6): the image boots in server mode with its edge's socket, as a VM runs it. The
  // smoke proves the mode by what the server answers a stranger, never by its start line.
  describe.skipIf(process.platform === "win32")("the boot smoke", () => {
    const boot = () => (workflow.jobs["build-and-smoke"].steps as { name?: string; run?: string }[]).find((step) => step.name?.startsWith("Boot the container"))!;
    const DOCKER = `#!/bin/bash
printf '%s\\n' "$*" >> "$FAKE_LOG"
case $1 in
  run) echo container ;;
  inspect) echo "$FAKE_HEALTH" ;;
  logs) echo "dmzbot server on http://127.0.0.1:8799" ;;
  exec)
    [ "$2" = dmz ] || exit 64
    case "$*" in
      *HEAD*|*" -I "*) exit 65 ;;
      *--unix-socket\\ /run/dmzbot/http.sock*/api/health*) printf %s "$FAKE_EDGE_HEALTH" ;;
      *--unix-socket\\ /run/dmzbot/http.sock*/api/bots*) printf %s "$FAKE_BOTS" ;;
      *--unix-socket\\ /run/dmzbot/http.sock*/.well-known/dmzbot/environment*) printf %s "$FAKE_DESCRIPTOR" ;;
      *http://127.0.0.1:8799/api/health*) printf %s '{"app":"dmzbot","pid":7}' ;;
      *http://127.0.0.1:8799/*) printf %s '<html><body></body></html>' ;;
      *) exit 64 ;;
    esac ;;
  *) exit 64 ;;
esac
`;
    const DESCRIPTOR = '{"environmentId":"e","label":"l","capabilities":{"remoteSessions":true,"identity":true}}';
    function smoke(env: Record<string, string>) {
      const root = mkdtempSync(join(tmpdir(), "dmz-boot-smoke-"));
      temporaryDirectories.push(root);
      writeFileSync(join(root, "docker"), DOCKER, { mode: 0o755 });
      writeFileSync(join(root, "sleep"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const log = join(root, "log");
      writeFileSync(log, "");
      const result = spawnSync("bash", ["-e", "-c", boot().run!], {
        env: { PATH: `${root}:${process.env.PATH}`, FAKE_LOG: log, FAKE_HEALTH: "healthy", FAKE_EDGE_HEALTH: '{"ok":true}', FAKE_BOTS: "401", FAKE_DESCRIPTOR: DESCRIPTOR, ...env },
        encoding: "utf8",
      });
      return { ...result, calls: readFileSync(log, "utf8") };
    }

    it("starts the image in server mode, with the edge's socket in a tmpfs as the VM's compose gives it", () => {
      const result = smoke({});
      expect(result.status, result.stdout + result.stderr).toBe(0);
      const run = result.calls.split("\n").find((line) => line.startsWith("run "))!;
      for (const part of ["-e DMZ_MODE=server", "-e DMZ_PUBLIC_URL=https://", "-e DMZ_TUNNEL_SOCKET=/run/dmzbot/http.sock", "--tmpfs /run/dmzbot:mode=1777,size=1m", "dmzbot:ci"]) expect(run).toContain(part);
      expect(result.calls).toMatch(/^inspect .*\.State\.Health\.Status/m);
    });

    it.each([
      ["the image's own health check never passes", { FAKE_HEALTH: "unhealthy" }],
      ["the edge's health says more than {\"ok\":true}", { FAKE_EDGE_HEALTH: '{"ok":true,"version":"1.2.3"}' }],
      ["the edge's health is the loopback's", { FAKE_EDGE_HEALTH: '{"app":"dmzbot","pid":7}' }],
      ["a stranger reaches the bots", { FAKE_BOTS: "200" }],
    ])("fails when %s", (_, env) => {
      expect(smoke(env).status).not.toBe(0);
    });

    it("takes 403 as well as 401 from the bots", () => {
      const result = smoke({ FAKE_BOTS: "403" });
      expect(result.status, result.stdout + result.stderr).toBe(0);
    });

    // No desktop client (decisions.md#sem-desktop-e-celular): nothing reads shellApi, so the smoke neither asks for it
    // nor fetches the descriptor.
    it("does not mention shellApi and does not read the descriptor", () => {
      expect(boot().run).not.toMatch(/shellApi|desktop/i);
      expect(smoke({}).calls).not.toContain(".well-known");
    });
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
      expect(services.dmz.ports, file).toBeUndefined();
      if (file.startsWith("../deploy/")) {
        // The VM's Caddy is in the host's network, to see each client's real address in IPv4 and IPv6 (Docker's proxy hides
        // IPv6 behind the bridge's): nothing is published, and the host's firewall governs ports 80 and 443.
        expect(services.caddy.network_mode, file).toBe("host");
        expect(services.caddy.ports, file).toBeUndefined();
      } else {
        expect(services.caddy.network_mode, file).toBeUndefined();
        expect(services.caddy.ports.length, file).toBeGreaterThan(0);
      }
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

  // The image's build itself refuses a Caddy without the WAF or the rate limit, so building it is the proof.
  it("is built by every run of docker.yml, before the stack that runs it", () => {
    const steps = workflow.jobs["build-and-smoke"].steps as { name?: string; run?: string }[];
    const edge = steps.findIndex((step) => step.run?.trim() === "docker build -t dmzbot-caddy:ci deploy/caddy");
    expect(edge).toBeGreaterThan(-1);
    expect(edge).toBeLessThan(steps.findIndex((step) => step.name?.startsWith("Run the tenant stack")));
  });
});
