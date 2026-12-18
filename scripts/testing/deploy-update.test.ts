import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { COSIGN_IDENTITY, COSIGN_ISSUER, FAKE_COSIGN, signature, verifyLibFor, writeSignatures } from "./fake-cosign.ts";


const ROOT = join(import.meta.dirname, "..", "..");
const SCRIPT = join(ROOT, "deploy", "update.sh");
const FAKE = join(import.meta.dirname, "fake-compose-docker.mjs");
const REPO = "ghcr.io/xxxphenomxxx/dmzbot";
const posix = process.platform !== "win32";

const id = (letter: string) => `sha256:${letter.repeat(64)}`;
const OLD = { id: id("a"), refs: [`${REPO}:latest`, `${REPO}@${id("1")}`], version: "0.1.150", local: true, engine: true };
const NEW = { id: id("b"), refs: [`${REPO}@${id("2")}`, `${REPO}:v0.1.151`], version: "0.1.151", local: false, engine: true };
const ENV = "DOMAIN=bots.example.test\nDMZ_SIGNIN_EMAILS=owner@example.test\n";
/** .env after a rollback: as it was, with the version that ran before pinned by its digest, so a tag that moved since
 * (the installer's `stable`) cannot bring the undone version back on a later run of the installer. */
const ROLLED_BACK = `${ENV}DMZ_IMAGE=${OLD.refs[1]}\n`;

/** A made-up GHCR token: the tests look for it in every argument and every line of output. */
const GHCR_SECRET = "ghp_f4k3t0k3nf0rth3upd4t3r0123456789";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// One fake docker for the whole file, answering over loopback: an update makes about 60 docker calls, and starting Node
// for each was most of this file's time. Each install keeps its own state folder (FAKE_DOCKER_DIR), as before.
let fakeDocker: ChildProcess | undefined;
let fakeDockerPort = 0;
// Loaded only where the file runs: Windows skips it, and loading it there failed with a SyntaxError.
let client: (port: number) => string;
beforeAll(async () => {
  if (!posix) return;
  ({ client } = await import("./fake-compose-docker.mjs"));
  fakeDocker = spawn(process.execPath, [FAKE], { env: { ...process.env, FAKE_DOCKER_SERVE: "1" }, stdio: ["pipe", "pipe", "inherit"] });
  fakeDockerPort = await new Promise<number>((resolve, reject) => {
    let said = "";
    fakeDocker!.stdout!.on("data", (chunk) => { said += chunk; if (said.includes("\n")) resolve(Number(said.trim())); });
    fakeDocker!.once("exit", (code) => reject(new Error(`the fake docker exited (${code}) before it listened`)));
  });
});
afterAll(() => { fakeDocker?.stdin?.end(); fakeDocker?.kill(); });

/** Every file under `dir` with its content: what "the data as it was" means. */
function tree(dir: string, prefix = ""): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) Object.assign(files, tree(path, `${prefix}${name}/`));
    else files[`${prefix}${name}`] = readFileSync(path, "utf8");
  }
  return files;
}

/** A stable.json as promote-stable.yml writes it: the newest entry first, then every version stable before it. */
function stableRecord(version: string, image: string, earlier: string[] = []) {
  const history = [version, ...earlier].map((entry, at) => ({ version: entry, promotedAt: `2026-11-${String(10 - at).padStart(2, "0")}T00:00:00.000Z` }));
  return JSON.stringify({ channel: "stable", version, image, cloudHomeImage: `${REPO}-cloud-home@${id("9")}`, platforms: ["linux/amd64", "linux/arm64"], promotedAt: history[0]!.promotedAt, history }, null, 2);
}

/** A Compose install on version 0.1.150 with some data, and a stable channel that names `target`. */
function install(target: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), "dmz-update-"));
  dirs.push(root);
  const deploy = join(root, "deploy");
  const fake = join(root, "fake");
  const data = join(fake, "volumes", "deploy_data");
  mkdirSync(join(root, "bin"));
  mkdirSync(deploy);
  mkdirSync(join(data, ".dmzbot"), { recursive: true });
  writeFileSync(join(data, ".dmzbot", "bots.json"), '[{"name":"Mira"}]');
  writeFileSync(join(data, "started-by.txt"), "0.1.150\n");
  copyFileSync(SCRIPT, join(deploy, "update.sh"));
  writeFileSync(join(deploy, "docker-compose.yml"), "services: {}\n");
  writeFileSync(join(deploy, ".env"), ENV);
  writeFileSync(join(root, "bin", "docker"), client(fakeDockerPort));
  chmodSync(join(root, "bin", "docker"), 0o755);
  // The VM's checks (deploy/lib/verify.sh): the stand-in cosign at the checksum the lib pins, a token, and no way to download another cosign.
  mkdirSync(join(deploy, "lib"));
  mkdirSync(join(deploy, "bin"));
  writeFileSync(join(deploy, "lib", "verify.sh"), verifyLibFor());
  writeFileSync(join(deploy, "bin", "cosign"), FAKE_COSIGN, { mode: 0o755 });
  writeFileSync(join(root, "ghcr-token"), `${GHCR_SECRET}\n`, { mode: 0o600 });
  writeFileSync(join(root, "bin", "curl"), '#!/bin/sh\ncase "$*" in *sigstore*) echo "curl: the network is not here" >&2; exit 22 ;; esac\nexec /usr/bin/curl "$@"\n', { mode: 0o755 });
  const next = { ...NEW, ...target };
  const digestOf = (image: { refs: string[] }) => image.refs.find((ref) => ref.includes("@sha256:"))?.split("@")[1] ?? "";
  const signedFile = join(fake, "cosign-signed");
  /** What the release's workflow signed: the image by its tag and its digest, at the tag of its version. */
  const signedAsReleased = () => signature(COSIGN_IDENTITY(next.version), COSIGN_ISSUER, `${REPO}:v${next.version}`, digestOf(next));
  writeSignatures(signedFile, [signedAsReleased()]);
  // A version that never answers is waited for; two seconds of that is enough here.
  const wait = ["silent", "no-edge", "edge-other"].includes(next.behaviour ?? "") ? { DMZ_UPDATE_WAIT_S: "2" } : {};
  writeFileSync(join(fake, "state.json"), JSON.stringify({
    serial: 1, composeReadsPin: true, defaultImage: `${REPO}:latest`, dataVolume: "deploy_data", images: [OLD, next],
    containers: { dmz: { id: "dmz-1", image: OLD.id, status: "running", restarts: 0 }, caddy: { id: "caddy-1", status: "running" } },
    ...extra,
  }));
  writeFileSync(join(root, "stable.json"), stableRecord(next.version, next.refs[0]!));
  const state = () => JSON.parse(readFileSync(join(fake, "state.json"), "utf8"));
  const run = (args: string[] = [], options: { input?: string; env?: Record<string, string>; umask?: string } = {}) => {
    const script = [join(deploy, "update.sh"), ...args];
    const command = options.umask ? ["-c", `umask ${options.umask}; exec bash "$0" "$@"`, ...script] : script;
    const result = spawnSync("bash", command, {
      encoding: "utf8", input: options.input ?? "", timeout: 60_000,
      env: {
        // sbin: sha256sum is /sbin/sha256sum on macOS.
        PATH: `${join(root, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: root, FAKE_DOCKER_DIR: fake,
        DMZ_STABLE_URL: `file://${join(root, "stable.json")}`, DMZ_NEWEST_URL: `file://${join(root, "newest.json")}`,
        DMZ_UPDATE_POLL_S: "0", DMZ_UPDATE_WAIT_S: "120", DMZ_UPDATE_ENGINE_WAIT_S: "1", ...wait,
        DMZ_GHCR_TOKEN_FILE: join(root, "ghcr-token"), FAKE_COSIGN_SIGNED: signedFile, FAKE_COSIGN_LOG: join(fake, "cosign.log"), ...options.env,
      },
    });
    return { ...result, said: result.stdout.trim().split("\n") };
  };
  const calls = () => (existsSync(join(fake, "calls.log")) ? readFileSync(join(fake, "calls.log"), "utf8").trim().split("\n") : []);
  /** The copies of the data an update made, oldest first: one Docker volume each. */
  const copies = () => readdirSync(join(fake, "volumes")).filter((name) => name.startsWith("deploy_data-before-update-")).sort();
  const cosign = () => (existsSync(join(fake, "cosign.log")) ? readFileSync(join(fake, "cosign.log"), "utf8").trim().split("\n") : []);
  return {
    root, deploy, fake, data, state, run, calls, copies, cosign, signedFile, signedAsReleased,
    setState: (patch: Record<string, unknown>) => writeFileSync(join(fake, "state.json"), JSON.stringify({ ...state(), ...patch })),
    env: () => readFileSync(join(deploy, ".env"), "utf8"),
    backup: () => {
      const [only, ...more] = copies();
      if (!only || more.length) throw new Error(`expected one copy of the data, found: ${copies().join(", ")}`);
      return join(fake, "volumes", only);
    },
    journal: () => existsSync(join(deploy, ".update", "journal")),
    last: () => existsSync(join(deploy, ".update", "last")),
  };
}

describe.skipIf(!posix)("deploy/update.sh", () => {
  it("is valid bash", () => {
    expect(spawnSync("bash", ["-n", SCRIPT]).status).toBe(0);
  });

  it("copies the data aside, pins the stable image by digest, and waits until the new version answers and can start bots", () => {
    const box = install();
    const before = tree(box.data);
    const done = box.run();
    expect(done.status, done.stdout + done.stderr).toBe(0);
    expect(done.said).toEqual([
      "Checking the signature of 0.1.151…",
      "Downloading 0.1.151…",
      "Stopping the server and copying its data aside…",
      "Starting 0.1.151…",
      "Waiting for it to answer and to be able to start bots…",
      "Updated from 0.1.150 to 0.1.151.",
      `The data from before the update is kept in the Docker volume ${box.copies()[0]} until the next update.`,
      "To go back to it: ./update.sh --rollback",
    ]);
    expect(box.copies()).toEqual([expect.stringMatching(/^deploy_data-before-update-\d{8}T\d{6}Z$/)]);
    expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${NEW.refs[0]}\n`);
    expect(box.state().containers.dmz).toMatchObject({ image: NEW.id, status: "running" });
    expect(tree(box.backup())).toEqual(before);
    expect(tree(box.data)["started-by.txt"]).toBe("0.1.150\n0.1.151\n");
    expect(box.journal()).toBe(false);
    const calls = box.calls();
    const order = [
      calls.findIndex((call) => call.startsWith("pull")), calls.indexOf("compose stop"), calls.findIndex((call) => call.includes("--entrypoint cp")),
      calls.findIndex((call) => call.includes("same /from /to")), calls.findIndex((call) => call.startsWith("compose up")),
      calls.findLastIndex((call) => call.includes("/api/health")),
    ];
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(calls.find((call) => call.includes("--entrypoint cp"))).toBe(
      `run --rm --network none --user 0:0 --label com.dmzbot.role=update-helper -v deploy_data:/from:ro -v ${box.copies()[0]}:/to --entrypoint cp ${OLD.id} -a /from/. /to/`,
    );
    // The server was stopped, and seen to be stopped, before the copy.
    expect(calls.slice(calls.indexOf("compose stop"), calls.findIndex((call) => call.includes("--entrypoint cp"))).some((call) => call.includes("{{.State.Running}}"))).toBe(true);
  });

  // The bots always run in the sandbox (2026-12-12-09, Q62): an install that opted out is put back by the installer first.
  it("refuses an install whose bots were taken out of the sandbox, and changes nothing", () => {
    for (const nobox of [
      "DOMAIN=bots.example.test\nCOMPOSE_FILE=docker-compose.yml:compose.nobox.yaml\n",
      "DOMAIN=bots.example.test\nDMZ_BOT_BOX=0\n",
    ]) {
      const refused = install();
      writeFileSync(join(refused.deploy, ".env"), nobox);
      const run = refused.run([]);
      expect(run.status, run.stdout + run.stderr).toBe(4);
      expect(run.said.at(-1)).toBe("This install runs its bots without the sandbox. Run the install command again, which puts them in it, then run this again. Nothing was changed.");
      expect(refused.env()).toBe(nobox);
      expect(refused.copies()).toEqual([]);
      expect(refused.calls()).not.toContain("compose stop");
    }
  });

  it("never moves an install whose bots run in the sandbox to an image without it, --allow-older or not", () => {
    const boxed = "DOMAIN=bots.example.test\nCOMPOSE_FILE=docker-compose.yml:compose.box.yaml\n";
    const refused = install();
    writeFileSync(join(refused.deploy, ".env"), boxed);
    for (const args of [[], ["--image", NEW.refs[1]!, "--allow-older"]]) {
      const run = refused.run(args);
      expect(run.status, run.stdout + run.stderr).toBe(4);
      expect(run.said.at(-1)).toBe("This install runs its bots in the sandbox, and 0.1.151 has none, so it would run them without it. Nothing was changed.");
    }
    expect(refused.env()).toBe(boxed);
    expect(refused.copies()).toEqual([]);
    expect(refused.calls()).not.toContain("compose stop");
    expect(refused.state().containers.dmz).toMatchObject({ image: OLD.id, status: "running" });
    expect(refused.journal()).toBe(false);
    // An image with the sandbox goes ahead, and so does any image where the install has no sandbox to lose.
    const sandboxed = install({ env: ["PATH=/usr/bin", "DMZ_SERVER_IMAGE=1"] });
    writeFileSync(join(sandboxed.deploy, ".env"), boxed);
    const updated = sandboxed.run();
    expect(updated.status, updated.stdout + updated.stderr).toBe(0);
    expect(sandboxed.state().containers.dmz).toMatchObject({ image: NEW.id, status: "running" });
    const plain = install();
    expect(plain.run().status).toBe(0);
  });

  // The bots always run in the sandbox (2026-12-12-09, Q62): a rollback to a version without it leaves the server stopped.
  it("puts back a version without the sandbox, never starts it, and says to run the installer again", () => {
    const box = install({ env: ["PATH=/usr/bin", "DMZ_SERVER_IMAGE=1"] });
    const boxed = "DOMAIN=bots.example.test\nCOMPOSE_FILE=docker-compose.yml:compose.box.yaml\n";
    writeFileSync(join(box.deploy, ".env"), boxed);
    expect(box.run().status).toBe(0);
    const back = box.run(["--rollback", "--yes"]);
    expect(back.status, back.stdout + back.stderr).toBe(2);
    expect(back.said).toContain("0.1.150 has no bots' sandbox, so it was not started: it would run them without it. The server stays stopped. Run the install command again, which installs a version with the sandbox.");
    expect(box.env()).toContain("COMPOSE_FILE=docker-compose.yml:compose.box.yaml\n");
    expect(box.state().containers.dmz?.status).not.toBe("running");
    // A version with the sandbox keeps its settings when it is the one put back.
    const kept = install({ env: ["PATH=/usr/bin", "DMZ_SERVER_IMAGE=1"] }, {});
    const state = kept.state();
    state.images[0].env = ["PATH=/usr/bin", "DMZ_SERVER_IMAGE=1"];
    writeFileSync(join(kept.fake, "state.json"), JSON.stringify(state));
    writeFileSync(join(kept.deploy, ".env"), "DOMAIN=bots.example.test\nCOMPOSE_FILE=docker-compose.yml:compose.box.yaml\n");
    expect(kept.run().status).toBe(0);
    expect(kept.run(["--rollback", "--yes"]).status).toBe(0);
    expect(kept.env()).toContain("COMPOSE_FILE=docker-compose.yml:compose.box.yaml\n");
  });

  it("changes nothing when it is run again", () => {
    const box = install();
    expect(box.run().status).toBe(0);
    const calls = box.calls().length;
    const again = box.run();
    expect(again.status).toBe(0);
    expect(again.said).toEqual(["Checking the signature of 0.1.151…", "Downloading 0.1.151…", "This server already runs 0.1.151. Nothing to do."]);
    expect(box.calls().slice(calls).some((call) => /^(compose (stop|up)|run|volume (create|rm))/.test(call))).toBe(false);
    expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${NEW.refs[0]}\n`);
  });

  // Q235 (2026-12-12-09): the server's health is asked as Caddy reaches it, through the edge socket, and only
  // {"ok":true} counts; a version that answers only on its own machine has lost the way in.
  it("asks the new version's health through Caddy's socket, and takes nothing but {\"ok\":true}", () => {
    const box = install();
    expect(box.run().status).toBe(0);
    const asked = box.calls().filter((call) => call.includes("/api/health\""));
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((call) => call.includes('--unix-socket "${DMZ_TUNNEL_SOCKET:-/run/dmzbot/http.sock}" "http://localhost/api/health"'))).toBe(true);
  });

  it.each([["its edge socket is not there", "no-edge"], ["its edge socket answers something else", "edge-other"]])("rolls back a version when %s", (_, behaviour) => {
    const box = install({ behaviour });
    const failed = box.run();
    expect(failed.status).toBe(1);
    expect(failed.said.slice(-3)).toEqual([
      "The update to 0.1.151 did not work: it did not answer within 2 seconds.",
      "Putting back the version and the data from before the update…",
      "Your server runs 0.1.150 again, with its data as it was before the update.",
    ]);
    expect(box.env()).toBe(ROLLED_BACK);
  });

  it("puts back the old image, its settings and the data when the new version never answers", () => {
    const box = install({ behaviour: "silent" });
    const before = tree(box.data);
    const failed = box.run();
    expect(failed.status).toBe(1);
    expect(failed.said.slice(-3)).toEqual([
      "The update to 0.1.151 did not work: it did not answer within 2 seconds.",
      "Putting back the version and the data from before the update…",
      "Your server runs 0.1.150 again, with its data as it was before the update.",
    ]);
    expect(box.env()).toBe(ROLLED_BACK);
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
    expect(box.state().containers.dmz).toMatchObject({ image: OLD.id, status: "running" });
    expect(box.state().containers.caddy.status).toBe("running");
    expect(box.journal()).toBe(false);
  });

  it("reads a container's state again when a read answers nothing, and the update goes on", () => {
    const box = install({ behaviour: "inspect-fails-once" });
    const done = box.run();
    expect(done.status, done.stdout + done.stderr).toBe(0);
    expect(done.said).toContain("Updated from 0.1.150 to 0.1.151.");
  });

  it("says a container that never answers a read could not be inspected, never that it is gone", () => {
    const box = install({ behaviour: "uninspectable" });
    const failed = box.run([], { env: { DMZ_UPDATE_WAIT_S: "2" } });
    expect(failed.status).toBe(1);
    expect(failed.said.at(-3)).toMatch(/^The update to 0\.1\.151 did not work: its container could not be inspected \(Docker answered nothing about dmz-\d+\)\.$/);
    expect(failed.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
  });

  it("counts three answers in a row only from one container", () => {
    // Each read finds another container that answers: no one of them has answered three times.
    const box = install({ behaviour: "replaced" });
    const failed = box.run([], { env: { DMZ_UPDATE_WAIT_S: "2" } });
    expect(failed.status).toBe(1);
    expect(failed.said.at(-3)).toBe("The update to 0.1.151 did not work: it did not answer within 2 seconds.");
  });

  it("says why in the server's own last words when the new version stops as it starts", () => {
    const box = install({ behaviour: "crashes", lastWords: "This data was written by a newer DmzBot." });
    const failed = box.run();
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain("The update to 0.1.151 did not work: it kept stopping as it started (This data was written by a newer DmzBot.).");
    expect(failed.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(tree(box.data)["started-by.txt"]).toBe("0.1.150\n0.1.150\n");
  });

  it("runs the new version's doctor on data that stops it from starting, and keeps the update when it then starts", () => {
    const box = install({ behaviour: "repairable", doctor: "repairs" });
    const done = box.run();
    expect(done.status, done.stdout + done.stderr).toBe(0);
    expect(done.said).toEqual([
      "Checking the signature of 0.1.151…",
      "Downloading 0.1.151…",
      "Stopping the server and copying its data aside…",
      "Starting 0.1.151…",
      "Waiting for it to answer and to be able to start bots…",
      "Running 0.1.151's doctor on the data before going back…",
      expect.stringMatching(/^The doctor repaired the data \(see .*\)\. Starting 0\.1\.151 once more…$/),
      "Updated from 0.1.150 to 0.1.151.",
      `The data from before the update is kept in the Docker volume ${box.copies()[0]} until the next update.`,
      "To go back to it: ./update.sh --rollback",
    ]);
    // It kept stopping as it started, so it ran in its own container with the server stopped.
    expect(box.state().doctorRuns).toEqual(["run"]);
    expect(box.calls()).toContain("compose run --rm --no-deps -T dmz dmzbot doctor --data --fix --json");
    expect(box.state().containers.dmz).toMatchObject({ image: NEW.id, status: "running" });
    expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${NEW.refs[0]}\n`);
  });

  it("rolls back as before when the doctor repairs nothing, or the new version has none", () => {
    for (const target of [{ behaviour: "crashes", doctor: "nothing" }, { behaviour: "crashes" }, { behaviour: "silent", doctor: "nothing" }]) {
      const box = install(target);
      const failed = box.run();
      expect(failed.status, JSON.stringify(target)).toBe(1);
      expect(failed.said).toContain("Running 0.1.151's doctor on the data before going back…");
      expect(failed.stdout).not.toContain("once more");
      expect(failed.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
      expect(box.state().containers.dmz.image).toBe(OLD.id);
      // A server still up is asked in its own container; one that stopped, in a one-off container.
      expect(box.state().doctorRuns).toEqual([target.behaviour === "silent" ? "exec" : "run"]);
    }
  });

  it("rolls back when the version the doctor repaired still does not start", () => {
    const box = install({ behaviour: "crashes", doctor: "repairs", lastWords: "still broken" });
    const failed = box.run();
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain("once more");
    expect(failed.stdout).toContain("The update to 0.1.151 did not work: it kept stopping as it started (still broken).");
    expect(box.state().containers.dmz.image).toBe(OLD.id);
  });

  it.each([
    [{ engine: false }, "no engine can start a bot on it, and one could before"],
    [{ behaviour: "no-caddy" }, "Caddy, which serves it to the internet, did not start again"],
    [{ serves: "0.1.149" }, "it says it is version 0.1.149, not 0.1.151"],
  ])("rolls back a version that answers but lost what worked before: %j", (target, why) => {
    const box = install(target);
    const failed = box.run();
    expect(failed.status, failed.stdout).toBe(1);
    expect(failed.stdout).toContain(`The update to 0.1.151 did not work: ${why}.`);
    expect(box.state().containers.dmz.image).toBe(OLD.id);
    expect(box.env()).toBe(ROLLED_BACK);
  });

  it("does not hold a missing engine against the new version when none worked before", () => {
    const box = install({ engine: false });
    box.setState({ images: [{ ...OLD, engine: false }, { ...NEW, engine: false }] });
    expect(box.run().status).toBe(0);
  });

  it("stops before touching the server when the image cannot be downloaded, the disk is short, or the Compose file is an old one", () => {
    for (const [extra, words] of [
      [{ failPull: true }, `Could not download ${NEW.refs[0]}`],
      [{ dataKb: 4_000_000, freeKb: 3_000_000 }, "There is not enough free disk for a copy of the data: it needs about 5320 MB and 2929 MB are free."],
      [{ composeReadsPin: false }, "does not take its image from DMZ_IMAGE"],
    ] as const) {
      const box = install({}, extra);
      const refused = box.run();
      expect(refused.status, words).toBe(4);
      expect(refused.stdout).toContain(words);
      expect(refused.stdout).toContain("Nothing was changed.");
      expect(box.calls().some((call) => /^compose (stop|up)/.test(call))).toBe(false);
      expect(box.env()).toBe(ENV);
      expect(box.journal()).toBe(false);
    }
  });

  it("starts the server again as it was when the copy of the data fails", () => {
    const box = install({}, { failCopy: true });
    const before = tree(box.data);
    const refused = box.run();
    expect(refused.status).toBe(4);
    expect(refused.said.at(-1)).toMatch(/^Copying the data aside failed, .* Nothing was changed, and the server was started again\.$/);
    expect(box.state().containers.dmz).toMatchObject({ image: OLD.id, status: "running" });
    expect(box.copies()).toEqual([]);
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
  });

  it("refuses a second update while one runs, an image built on the machine, and a channel record that names no pinned image", () => {
    const busy = install();
    mkdirSync(join(busy.deploy, ".update", "lock"), { recursive: true });
    writeFileSync(join(busy.deploy, ".update", "lock", "pid"), String(process.pid));
    const second = busy.run();
    expect(second.status).toBe(3);
    expect(second.stdout).toContain(`An update is already running here (process ${process.pid}).`);
    expect(existsSync(join(busy.deploy, ".update", "lock"))).toBe(true);

    const built = install();
    built.setState({ images: [{ ...OLD, refs: [`${REPO}:latest`] }, NEW] });
    const refused = built.run();
    expect(refused.status).toBe(4);
    expect(refused.stdout).toContain("runs an image built on this machine");
    expect(built.run(["--replace-local-build"]).status).toBe(0);

    const unpinned = install();
    writeFileSync(join(unpinned.root, "stable.json"), JSON.stringify({ version: "0.1.151", image: `${REPO}:latest` }));
    expect(unpinned.run().stdout).toContain("The stable channel names no image this script accepts. Nothing was changed.");
  });

  it("takes over a lock whose update is gone", () => {
    const box = install();
    mkdirSync(join(box.deploy, ".update", "lock"), { recursive: true });
    writeFileSync(join(box.deploy, ".update", "lock", "pid"), "999999");
    const done = box.run();
    expect(done.status, done.stdout + done.stderr).toBe(0);
  });

  // As the real-server check's step 6 runs it: killed while it waits for a version that never answers, then a `yes`
  // piped in. Its health checks run `docker compose exec`, which forwards standard input to the container: the answer
  // must still reach the question, and the old image, the data and .env (on a version tag) come back exactly.
  it("after an update killed while it waits, a piped yes puts the old image, the data and .env back", () => {
    const box = install({ behaviour: "silent" }, {
      images: [{ ...OLD, refs: [...OLD.refs, `${REPO}:v0.1.150`] }, { ...NEW, behaviour: "silent" }],
      signalOn: { match: "/api/health\"", signal: "SIGKILL" },
    });
    writeFileSync(join(box.deploy, ".env"), `${ENV}DMZ_IMAGE=${REPO}:v0.1.150\n`, { mode: 0o600 });
    const envBefore = box.env();
    const before = tree(box.data);
    expect(box.run().signal).toBe("SIGKILL");
    expect(box.journal()).toBe(true);
    expect(box.state().containers.dmz.image).toBe(NEW.id);
    const unanswered = box.run([], { input: "" });
    expect(unanswered.status, unanswered.stdout).toBe(4);
    expect(box.state().containers.dmz.image).toBe(NEW.id);
    const yes = box.run([], { input: "yes\n" });
    expect(yes.said.at(-1), yes.stdout).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(yes.status).toBe(1);
    expect(box.state().containers.dmz.image).toBe(OLD.id);
    expect(box.env()).toBe(envBefore);
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
    expect(box.journal()).toBe(false);
  });

  it("asks before it undoes an update an earlier run left unhealthy, says what that loses, and changes nothing without a yes", () => {
    const box = install({ behaviour: "silent" }, { signalOn: { step: "compose up", signal: "SIGKILL" } });
    const before = tree(box.data);
    const killed = box.run();
    expect(killed.signal).toBe("SIGKILL");
    expect(box.journal()).toBe(true);
    expect(box.env()).toContain("DMZ_IMAGE=");
    const next = box.run(["--check"]);
    expect(next.status).toBe(0);
    expect(next.stdout).toContain("An earlier update did not finish.");
    expect(box.journal()).toBe(true);
    // The new version has been running on the data since: nothing may take that away unasked.
    const since = tree(box.data);
    for (const unanswered of [box.run(), box.run([], { input: "no\n" }), box.run(["--rollback"])]) {
      expect(unanswered.status, unanswered.stdout).toBe(4);
      expect(unanswered.stdout).toMatch(/An earlier update to 0\.1\.151, started \S+Z, did not finish/);
      expect(unanswered.stdout).toContain("Everything made on this server since then (chats, files, settings) is lost.");
      expect(unanswered.said.at(-1)).toContain("Nothing was changed.");
      expect(tree(box.data)).toEqual(since);
      expect(box.journal()).toBe(true);
    }
    const repaired = box.run([], { input: "yes\n" });
    expect(repaired.said.slice(-3)).toEqual([
      "Going back, as asked.",
      "Putting back the version and the data from before the update…",
      "Your server runs 0.1.150 again, with its data as it was before the update.",
    ]);
    expect(repaired.status).toBe(1);
    expect(box.env()).toBe(ROLLED_BACK);
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
    expect(box.state().containers.dmz.image).toBe(OLD.id);
  });

  it("keeps a new version that turned out healthy when the update was killed while waiting for it", () => {
    const box = install({}, { signalOn: { match: "/api/health\"", signal: "SIGKILL" } });
    expect(box.run().signal).toBe("SIGKILL");
    const next = box.run();
    expect(next.status).toBe(0);
    expect(next.said.slice(0, 2)).toEqual(["The last update was interrupted after the new version had started, and it is healthy.", "Updated from 0.1.150 to 0.1.151."]);
    expect(next.said.at(-1)).toBe("This server already runs 0.1.151. Nothing to do.");
    expect(box.state().containers.dmz.image).toBe(NEW.id);
  });

  it("on Ctrl-C while copying, starts the server again with nothing changed; while waiting, puts the old version back", () => {
    const copying = install({}, { signalOn: { match: "--entrypoint cp ", signal: "SIGINT" } });
    const stopped = copying.run();
    expect(stopped.status).toBe(130);
    expect(stopped.stdout).toContain("The update stopped while it copied the data aside. Nothing was changed, and the server was started again.");
    expect(copying.state().containers.dmz).toMatchObject({ image: OLD.id, status: "running" });
    expect(copying.env()).toBe(ENV);
    expect(copying.journal()).toBe(false);

    const waiting = install({}, { signalOn: { match: "/api/health\"", signal: "SIGTERM" } });
    const before = tree(waiting.data);
    const back = waiting.run();
    expect(back.status).toBe(1);
    expect(back.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(waiting.env()).toBe(ROLLED_BACK);
    expect(tree(waiting.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
  });

  it("goes back on request after a good update, once, and only after a typed yes", () => {
    const box = install();
    const before = tree(box.data);
    expect(box.run().status).toBe(0);
    writeFileSync(join(box.data, ".dmzbot", "bots.json"), "[]");
    const declined = box.run(["--rollback"], { input: "no\n" });
    expect(declined.status).toBe(4);
    expect(box.state().containers.dmz.image).toBe(NEW.id);
    const back = box.run(["--rollback"], { input: "yes\n" });
    expect(back.status, back.stdout).toBe(0);
    expect(back.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
    expect(box.env()).toBe(ROLLED_BACK);
    expect(box.run(["--rollback", "--yes"]).stdout).toContain("There is no earlier update to go back from.");
  });

  // A released version's own tag, or a digest, never moves: .env comes back byte for byte. Only a moving tag (`stable`,
  // `latest`, or none) is replaced by the digest of the version that ran.
  it("puts .env back exactly when it named a tag that does not move", () => {
    for (const named of [`${REPO}:v0.1.150`, OLD.refs[1]!]) {
      const box = install({}, { images: [{ ...OLD, refs: [...OLD.refs, `${REPO}:v0.1.150`] }, NEW] });
      writeFileSync(join(box.deploy, ".env"), `${ENV}DMZ_IMAGE=${named}\n`, { mode: 0o600 });
      const before = box.env();
      expect(box.run().status).toBe(0);
      expect(box.env()).not.toBe(before);
      const back = box.run(["--rollback", "--yes"]);
      expect(back.status, back.stdout).toBe(0);
      expect(box.env(), named).toBe(before);
    }
    const moving = install();
    writeFileSync(join(moving.deploy, ".env"), `${ENV}DMZ_IMAGE=${REPO}:stable\n`);
    expect(moving.run().status).toBe(0);
    expect(moving.run(["--rollback", "--yes"]).status).toBe(0);
    expect(moving.env()).toBe(`${ENV}DMZ_IMAGE=${OLD.refs[1]}\n`);
  });

  // A hardened server answers `dmzbot doctor` without a session with a refusal, so before the server's own count
  // the check that a bot can still start never ran there.
  it("checks a hardened version's engines with the server's own count, where doctor is refused", () => {
    const hardened = { counts: true, doctor: false };
    const lost = install({ ...hardened, engine: false });
    lost.setState({ images: [{ ...OLD, ...hardened }, { ...NEW, ...hardened, engine: false }] });
    const failed = lost.run();
    expect(failed.status, failed.stdout).toBe(1);
    expect(failed.stdout).toContain("The update to 0.1.151 did not work: no engine can start a bot on it, and one could before.");
    const kept = install(hardened);
    kept.setState({ images: [{ ...OLD, ...hardened }, { ...NEW, ...hardened }] });
    expect(kept.run().status).toBe(0);
    expect(kept.state().containers.dmz.image).toBe(NEW.id);
  });

  // An install the installer made (2026-12-12-09, Q225): its Caddyfile is written again from install.env at each update,
  // with the installer's own template and function, so the domain and the list of addresses survive it.
  const installerInstall = (params = 'DOMAIN=bots.example.test\nACME_EMAIL=ops@example.test\nALLOWED_IPS="203.0.113.7 198.51.100.0/24"\nEDGE_AUTH_RATE_EVENTS=30\nEDGE_AUTH_RATE_WINDOW=1m\nEDGE_PAGE_RATE_EVENTS=1200\nEDGE_PAGE_RATE_WINDOW=1m\n') => {
    const box = install();
    rmSync(join(box.deploy, "docker-compose.yml"));
    writeFileSync(join(box.deploy, "compose.yaml"), "# Written by DmzBot's installer (deploy/install.sh), and written again each time it runs.\nname: dmzbot\nservices: {}\n");
    writeFileSync(join(box.deploy, "install.env"), params, { mode: 0o600 });
    mkdirSync(join(box.deploy, "lib"), { recursive: true });
    copyFileSync(join(ROOT, "deploy", "lib", "caddyfile.sh"), join(box.deploy, "lib", "caddyfile.sh"));
    copyFileSync(join(ROOT, "deploy", "caddy", "Caddyfile.template"), join(box.deploy, "Caddyfile.template"));
    writeFileSync(join(box.deploy, "Caddyfile"), "bots.example.test {\n}\n");
    return box;
  };

  it("writes an installer's Caddyfile again from install.env, which it never writes, while Caddy is stopped with the server", () => {
    const box = installerInstall();
    const params = readFileSync(join(box.deploy, "install.env"), "utf8");
    // Under umask 000, as a root shell may have it: the file root starts Caddy from is still the owner's alone to change.
    const done = box.run([], { umask: "000" });
    expect(done.status, done.stdout).toBe(0);
    const caddyfile = readFileSync(join(box.deploy, "Caddyfile"), "utf8");
    expect(caddyfile).toContain("\nbots.example.test {\n");
    expect(caddyfile).toContain("@blocked not remote_ip 203.0.113.7 198.51.100.0/24\n");
    expect((statSync(join(box.deploy, "Caddyfile")).mode & 0o777).toString(8)).toBe("644");
    expect(readFileSync(join(box.deploy, "install.env"), "utf8")).toBe(params);
    expect((statSync(join(box.deploy, "install.env")).mode & 0o777).toString(8)).toBe("600");
    // `compose stop` stops Caddy with the server, and `up` starts it on the new file: its admin API is off, so it reads it
    // only when it starts.
    expect(box.calls()).toContain("compose stop");
    expect(box.calls()).not.toContain("compose restart caddy");
    // A rollback puts back the Caddyfile from before, as it does the rest.
    expect(box.run(["--rollback", "--yes"]).status).toBe(0);
    expect(readFileSync(join(box.deploy, "Caddyfile"), "utf8")).toBe("bots.example.test {\n}\n");
  });

  it("refuses an installer's install without its parameters or with one the Caddyfile cannot take, before stopping anything", () => {
    for (const [prepare, says] of [
      [(deploy: string) => rmSync(join(deploy, "install.env")), "This install has no install.env, lib/caddyfile.sh or Caddyfile.template beside it. Run the install command again, which writes them, then run this again. Nothing was changed."],
      [(deploy: string) => writeFileSync(join(deploy, "install.env"), "DOMAIN=bots.example.test\nACME_EMAIL=ops@example.test\nALLOWED_IPS=203.0.113.7,198.51.100.0/24\n"), "ALLOWED_IPS in install.env is not a list of addresses like 203.0.113.7 198.51.100.0/24."],
    ] as const) {
      const box = installerInstall();
      prepare(box.deploy);
      const refused = box.run();
      expect(refused.status, refused.stdout).toBe(4);
      expect(refused.stdout + refused.stderr).toContain(says);
      expect(box.calls()).not.toContain("compose stop");
      expect(readFileSync(join(box.deploy, "Caddyfile"), "utf8")).toBe("bots.example.test {\n}\n");
    }
  });

  it("says how to move this repository's docker-compose.yml when it still has Caddy in the server's network", () => {
    const box = install();
    writeFileSync(join(box.deploy, "docker-compose.yml"), 'services:\n  caddy:\n    network_mode: "service:dmz"\n');
    expect(box.run(["--check"]).stdout).toContain("git pull brings the current one");
    const done = box.run();
    expect(done.status).toBe(0);
    expect(done.stdout).toContain("Note: this docker-compose.yml runs Caddy in the server's network");
    expect(readFileSync(join(box.deploy, "docker-compose.yml"), "utf8")).toContain("network_mode");
  });

  it("puts the old version back when Docker cannot start the new one at all", () => {
    const box = install({}, { failUp: NEW.id });
    const failed = box.run();
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain("Docker could not start 0.1.151");
    expect(failed.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(box.state().containers.dmz).toMatchObject({ image: OLD.id, status: "running" });
    expect(box.env()).toBe(ROLLED_BACK);
  });

  it("when the data cannot be put back: leaves the data and the copy as they are, keeps the journal, and tries again only when asked", () => {
    const box = install({ behaviour: "silent" }, { failRestore: true });
    const before = tree(box.data);
    const failed = box.run();
    expect(failed.status).toBe(2);
    expect(failed.stdout).toContain(`The data could not be put back from the Docker volume ${box.copies()[0]}`);
    expect(failed.said.at(-1)).toContain("./update.sh --rollback tries again");
    // Nothing half-restored, no old version started on the data the new one left, and nothing forgotten.
    const left = tree(box.data);
    expect(left).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.151\n" });
    expect(tree(box.backup())).toEqual(before);
    expect(box.state().containers.dmz.status).toBe("exited");
    expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${NEW.refs[0]}\n`);
    expect(box.journal()).toBe(true);

    // The next update neither replaces the copy nor touches the data until someone says yes.
    box.setState({ failRestore: false });
    const next = box.run();
    expect(next.status).toBe(4);
    expect(next.stdout).toContain("was being undone, and putting its data back did not finish.");
    expect(tree(box.data)).toEqual(left);
    expect(tree(box.backup())).toEqual(before);
    expect(box.calls().filter((call) => call.includes("--entrypoint cp"))).toHaveLength(1);

    const back = box.run(["--rollback", "--yes"]);
    expect(back.status, back.stdout).toBe(0);
    expect(back.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
    expect(box.env()).toBe(ROLLED_BACK);
    expect(box.journal()).toBe(false);
  });

  // 2026-12-12-09, NC-1 of Task 1: the data folder is a file system of DATA_QUOTA_GB. A restore that first copied the
  // copy into a folder inside the data needed room for both, and failed from about half the quota on.
  it("puts the data back over the data, so a rollback fits a data folder at about 70 % of its quota", () => {
    const box = install({ behaviour: "silent" }, { quotaKb: 1000 });
    writeFileSync(join(box.data, "attachments.bin"), "x".repeat(700 * 1024));
    const before = tree(box.data);
    const back = box.run();
    expect(back.status, back.stdout).toBe(1);
    expect(back.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
    expect(tree(box.backup())).toEqual(before);
  });

  it("when putting the data back stops partway: keeps the whole copy outside the quota, leaves the server stopped, and names --rollback", () => {
    const box = install({ behaviour: "silent" });
    writeFileSync(join(box.data, "attachments.bin"), "x".repeat(700 * 1024));
    const before = tree(box.data);
    // The copy does not fit once the data is gone (a disk that filled meanwhile): it stops partway.
    box.setState({ quotaKb: 500 });
    const failed = box.run();
    expect(failed.status).toBe(2);
    expect(failed.stdout).toContain(`Putting the data back from the Docker volume ${box.copies()[0]} stopped partway`);
    expect(failed.said.at(-1)).toBe("Once the cause is fixed, ./update.sh --rollback puts the whole copy back again.");
    expect(failed.stdout).not.toContain("To run the server on the data as it is");
    expect(tree(box.backup())).toEqual(before);
    expect(box.state().containers.dmz.status).toBe("exited");
    expect(box.journal()).toBe(true);

    box.setState({ quotaKb: 1000 });
    const again = box.run(["--rollback", "--yes"]);
    expect(again.status, again.stdout).toBe(0);
    expect(again.said.at(-1)).toBe("Your server runs 0.1.150 again, with its data as it was before the update.");
    expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
  });

  // The restore deletes the data before it copies: only a copy read whole and not empty may stand in for it.
  it("puts nothing back from an empty copy: the data stays as it is, the server stays stopped, and the journal is kept", () => {
    const box = install({ behaviour: "silent" }, { failRestore: true });
    expect(box.run().status).toBe(2);
    const left = tree(box.data);
    for (const name of readdirSync(box.backup())) rmSync(join(box.backup(), name), { recursive: true, force: true });
    box.setState({ failRestore: false });
    const again = box.run(["--rollback", "--yes"]);
    expect(again.status).toBe(2);
    expect(again.stdout).toContain(`The data could not be put back from the Docker volume ${box.copies()[0]}`);
    expect(again.stdout).toContain("Neither was changed: the data is as 0.1.151 left it, and the volume still holds the copy. The server is stopped.");
    expect(tree(box.data)).toEqual(left);
    expect(box.state().containers.dmz.status).toBe("exited");
    expect(box.journal()).toBe(true);
  });

  it("leaves the data file system's lost+found where it is when it puts the data back over the data", () => {
    const box = install({ behaviour: "silent" }, { failRestore: true, quotaKb: 1000 });
    const before = tree(box.data);
    expect(box.run().status).toBe(2);
    // What e2fsck recovered after the copy was made: not the server's data, and not the restore's to delete.
    mkdirSync(join(box.data, "lost+found"));
    writeFileSync(join(box.data, "lost+found", "#1234"), "recovered");
    box.setState({ failRestore: false });
    const back = box.run(["--rollback", "--yes"]);
    expect(back.status, back.stdout).toBe(0);
    expect(tree(box.data)).toEqual({ ...before, "lost+found/#1234": "recovered", "started-by.txt": "0.1.150\n0.1.150\n" });
  });

  it("names no version itself without a channel: it refuses and changes nothing", () => {
    const box = install();
    // A closed local proxy: were a default channel ever looked up, nothing would leave this machine.
    const offline = { DMZ_STABLE_URL: "", DMZ_NEWEST_URL: "", https_proxy: "http://127.0.0.1:9", HTTPS_PROXY: "http://127.0.0.1:9" };
    const refused = box.run([], { env: offline });
    expect(refused.status).toBe(4);
    expect(refused.said.at(-1)).toBe("Name the version to install: ./update.sh --version X.Y.Z or --image registry/image@sha256:…. Nothing was changed.");
    expect(box.env()).toBe(ENV);
    expect(box.calls().some((call) => /^(pull|compose (stop|up)|run|volume)/.test(call))).toBe(false);
  });

  it("takes a named version from the repository of the install's own image", () => {
    const own = "registry.example.test/acme/dmzbot";
    const box = install();
    box.setState({ images: [{ ...OLD, refs: [`${own}@${id("1")}`] }, { ...NEW, refs: [`${own}@${id("2")}`, `${own}:v0.1.151`] }] });
    writeFileSync(join(box.deploy, ".env"), `${ENV}DMZ_IMAGE=${own}@${id("1")}\n`, { mode: 0o600 });
    writeSignatures(box.signedFile, [signature(COSIGN_IDENTITY("0.1.151"), COSIGN_ISSUER, `${own}:v0.1.151`, id("2"))]);
    const done = box.run(["--version", "0.1.151"]);
    expect(done.status, done.stdout).toBe(0);
    // The version asked for is verified as the tag it names, and what is downloaded is the digest that was verified.
    expect(box.calls()).toContain(`pull -q ${own}@${id("2")}`);
    expect(box.calls().some((call) => call.includes(REPO))).toBe(false);
    expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${own}@${id("2")}\n`);
  });

  it("reads the repository from the running image when .env names only this machine's own tag, as after a rollback", () => {
    const own = "registry.example.test/acme/dmzbot";
    const box = install();
    box.setState({ images: [{ ...OLD, refs: [`${own}@${id("1")}`, "dmzbot-before-update:local"] }, { ...NEW, refs: [`${own}@${id("2")}`, `${own}:v0.1.151`] }] });
    writeFileSync(join(box.deploy, ".env"), `${ENV}DMZ_IMAGE=dmzbot-before-update:local\n`, { mode: 0o600 });
    writeSignatures(box.signedFile, [signature(COSIGN_IDENTITY("0.1.151"), COSIGN_ISSUER, `${own}:v0.1.151`, id("2"))]);
    const done = box.run(["--version", "0.1.151"]);
    expect(done.status, done.stdout).toBe(0);
    expect(box.calls()).toContain(`pull -q ${own}@${id("2")}`);
  });

  it("updates to a named version, and --check changes nothing", () => {
    const box = install();
    const check = box.run(["--check"]);
    expect(check.said).toEqual(["This server runs 0.1.150.", "./update.sh would update it to 0.1.151."]);
    expect(box.calls().some((call) => /^(pull|compose (stop|up)|run|volume)/.test(call))).toBe(false);
    expect(existsSync(join(box.deploy, ".update"))).toBe(false);
    const done = box.run(["--version", "v0.1.151"]);
    expect(done.status, done.stdout).toBe(0);
    expect(box.calls()).toContain(`pull -q ${NEW.refs[0]}`);
    expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${NEW.refs[0]}\n`);
  });

  it("reads the version from the record's top level, whatever its history holds", () => {
    const box = install();
    writeFileSync(join(box.root, "stable.json"), stableRecord("0.1.151", NEW.refs[0]!, ["0.1.150", "0.1.149", "0.1.148"]));
    const done = box.run();
    expect(done.status, done.stdout).toBe(0);
    expect(done.said).toContain("Updated from 0.1.150 to 0.1.151.");
    // Keys in any order, on one line, with the history before the version.
    const again = install();
    writeFileSync(join(again.root, "stable.json"), JSON.stringify({ history: [{ version: "0.1.151" }, { version: "0.1.140" }], image: NEW.refs[0], version: "0.1.151" }));
    expect(again.run().said).toContain("Updated from 0.1.150 to 0.1.151.");
    // A record whose top level names no version is refused, not read from its history.
    const bare = install();
    writeFileSync(join(bare.root, "stable.json"), JSON.stringify({ image: NEW.refs[0], history: [{ version: "0.1.151" }] }));
    const refused = bare.run();
    expect(refused.status).toBe(4);
    expect(refused.stdout).toContain("The stable channel names no image this script accepts.");
  });

  it("carries on when the terminal closes in the middle of an update", () => {
    const box = install({}, { signalOn: { match: "/api/health\"", signal: "SIGHUP" } });
    const done = box.run();
    expect(done.signal).toBe(null);
    expect(done.status, done.stdout).toBe(0);
    expect(done.said).toContain("Updated from 0.1.150 to 0.1.151.");
    expect(box.state().containers.dmz.image).toBe(NEW.id);
    expect(box.journal()).toBe(false);
  });

  it("on Ctrl-C while it looks at an earlier run's unfinished update, changes nothing", () => {
    const box = install({ behaviour: "silent" }, { signalOn: { step: "compose up", signal: "SIGKILL" } });
    expect(box.run().signal).toBe("SIGKILL");
    const since = tree(box.data);
    box.setState({ signalOn: { match: "State.Status", signal: "SIGINT" } });
    const stopped = box.run([], { input: "yes\n" });
    expect(stopped.status).toBe(130);
    expect(stopped.said.slice(-2)).toEqual(["Interrupted.", "Nothing was changed."]);
    expect(box.journal()).toBe(true);
    expect(tree(box.data)).toEqual(since);
    expect(box.calls().some((call) => call.includes("cp -a /from/. /to/"))).toBe(false);
  });

  it("keeps the server as it is when an earlier update is left unfinished and the owner says keep", () => {
    const box = install({ behaviour: "silent" }, { signalOn: { match: "/api/health\"", signal: "SIGKILL" } });
    expect(box.run().signal).toBe("SIGKILL");
    const kept = box.run([], { input: "keep\n" });
    expect(kept.status, kept.stdout).toBe(0);
    expect(kept.stdout).toContain("Left as it is.");
    expect(kept.said.at(-1)).toBe("This server already runs 0.1.151. Nothing to do.");
    expect(box.state().containers.dmz.image).toBe(NEW.id);
    expect(box.journal()).toBe(false);
    expect(box.last()).toBe(true);
  });

  it("never goes to an older version unless told to, judged by the version the server says it is", () => {
    // 0.1.152 runs, and stable is still 0.1.151.
    const newer = install();
    newer.setState({ images: [{ ...OLD, version: "0.1.152" }, NEW] });
    const refused = newer.run();
    expect(refused.status).toBe(5);
    expect(refused.stdout).toContain("This server runs 0.1.152, which is newer than 0.1.151.");
    expect(refused.said.at(-1)).toContain("Nothing was changed. To go ahead anyway, with the data copied first: ./update.sh --allow-older");
    expect(newer.calls().some((call) => /^(compose (stop|up)|run)/.test(call))).toBe(false);
    expect(newer.env()).toBe(ENV);
    expect(newer.journal()).toBe(false);
    expect(newer.copies()).toEqual([]);
    expect(newer.run(["--check"]).stdout).toContain("./update.sh would change nothing without --allow-older.");
    const told = newer.run(["--allow-older"]);
    expect(told.status, told.stdout).toBe(0);
    expect(told.said).toContain("Updated from 0.1.152 to 0.1.151.");

    // A build of main (`latest`) is labelled with the branch; it says the version of the release it was built after.
    const main = install();
    main.setState({ images: [{ ...OLD, version: undefined, label: "main", serves: "0.1.151" }, NEW] });
    const same = main.run();
    expect(same.status).toBe(5);
    expect(same.stdout).toContain("This server runs a build of main that says 0.1.151, and may hold changes made after 0.1.151 was released.");
    const behind = install();
    behind.setState({ images: [{ ...OLD, version: undefined, label: "main", serves: "0.1.150" }, NEW] });
    const moved = behind.run();
    expect(moved.status, moved.stdout).toBe(0);
    expect(behind.state().containers.dmz.image).toBe(NEW.id);
  });

  it("does not copy the data until the server has stopped, and drops a copy that does not match", () => {
    for (const [extra, words] of [
      [{ failStop: true }, "The server could not be stopped"],
      [{ corruptCopy: true }, "Copying the data aside failed, or the copy did not match the data"],
    ] as const) {
      const box = install({}, extra);
      const before = tree(box.data);
      const refused = box.run();
      expect(refused.status, words).toBe(4);
      expect(refused.said.at(-1)).toContain(words);
      expect(refused.said.at(-1)).toContain("Nothing was changed, and the server was started again.");
      expect(box.state().containers.dmz.image).toBe(OLD.id);
      expect(box.env()).toBe(ENV);
      expect(box.copies()).toEqual([]);
      expect(box.journal()).toBe(false);
      if ("failStop" in extra) expect(box.calls().some((call) => call.includes("--entrypoint cp"))).toBe(false);
      else expect(tree(box.data)).toEqual({ ...before, "started-by.txt": "0.1.150\n0.1.150\n" });
    }
  });

  it("keeps the copy from the update before until the next copy has been checked", () => {
    const NEWER = { id: id("c"), refs: [`${REPO}@${id("3")}`, `${REPO}:v0.1.152`], version: "0.1.152", local: false, engine: true };
    const box = install();
    expect(box.run().status).toBe(0);
    const [first] = box.copies();
    box.setState({ images: [...box.state().images, NEWER] });
    writeFileSync(join(box.root, "stable.json"), stableRecord("0.1.152", NEWER.refs[0]!, ["0.1.151"]));
    writeSignatures(box.signedFile, [box.signedAsReleased(), signature(COSIGN_IDENTITY("0.1.152"), COSIGN_ISSUER, `${REPO}:v0.1.152`, id("3"))]);
    box.setState({ corruptCopy: true });
    expect(box.run().status).toBe(4);
    expect(box.copies()).toEqual([first]);
    expect(box.last()).toBe(true);
    const done = box.run();
    expect(done.status, done.stdout).toBe(0);
    expect(done.said).toContain("Updated from 0.1.151 to 0.1.152.");
    expect(box.copies()).toHaveLength(1);
    expect(box.copies()[0]).not.toBe(first);
  });

  it("takes the newest release until a first version is made stable, and stops on a channel it cannot reach", () => {
    const box = install();
    rmSync(join(box.root, "stable.json"));
    writeFileSync(join(box.root, "newest.json"), JSON.stringify({ tag_name: "v0.1.151", html_url: "https://example.test/release", assets: [{ name: "x", version: "9.9.9" }] }));
    const done = box.run();
    expect(done.status, done.stdout).toBe(0);
    expect(done.said[0]).toBe("No version has been made stable yet, so this takes the newest release, 0.1.151.");
    expect(box.calls()).toContain(`pull -q ${NEW.refs[0]}`);
    expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${NEW.refs[0]}\n`);

    const unreachable = install();
    const refused = unreachable.run([], { env: { DMZ_STABLE_URL: "http://127.0.0.1:9/stable.json" } });
    expect(refused.status).toBe(4);
    expect(refused.stdout).toContain("Could not read the stable channel");
    expect(unreachable.calls().some((call) => call.startsWith("pull"))).toBe(false);
  });

  it.skipIf(process.getuid?.() === 0)("says plainly that the install folder cannot be written, and changes nothing", () => {
    const box = install();
    chmodSync(box.deploy, 0o555);
    try {
      const refused = box.run();
      expect(refused.status).toBe(4);
      expect(refused.stdout).toContain("cannot be written by this user");
    } finally {
      chmodSync(box.deploy, 0o755);
    }
  });

  // The VM only runs an image whose signature checked (2026-12-12-09, Task 5): by digest, against docker.yml at the tag of its
  // release, and before the running server is touched. There is nothing to fall back to.
  describe("the signature of the image it moves to", () => {
    const unchanged = (box: ReturnType<typeof install>, run: ReturnType<ReturnType<typeof install>["run"]>) => {
      expect(run.status, run.stdout + run.stderr).toBe(4);
      expect(run.said.at(-1)).toMatch(/Nothing was changed\.$/);
      expect(box.calls().some((call) => /^(pull|compose (stop|up)|run|volume create)/.test(call))).toBe(false);
      expect(box.copies()).toEqual([]);
      expect(box.env()).toBe(ENV);
      expect(box.journal()).toBe(false);
      expect(box.state().containers.dmz).toMatchObject({ image: OLD.id, status: "running" });
    };

    it("signs in, verifies the digest at the release's tag, and only then downloads and stops, never with the token in an argument", () => {
      const box = install();
      const done = box.run();
      expect(done.status, done.stdout + done.stderr).toBe(0);
      expect(box.cosign()).toEqual([`cosign verify --certificate-identity ${COSIGN_IDENTITY("0.1.151")} --certificate-oidc-issuer ${COSIGN_ISSUER} ${NEW.refs[0]}`]);
      const calls = box.calls();
      const login = calls.indexOf("login ghcr.io -u dmzbot --password-stdin");
      expect(login).toBeGreaterThanOrEqual(0);
      expect(login).toBeLessThan(calls.findIndex((call) => call.startsWith("pull")));
      expect(calls.findIndex((call) => call.startsWith("pull"))).toBeLessThan(calls.indexOf("compose stop"));
      expect(calls.find((call) => call.startsWith("pull"))).toContain(NEW.refs[0]);
      expect([done.stdout, done.stderr, ...calls, ...box.cosign(), readFileSync(join(box.deploy, ".update", "update.log"), "utf8")].some((text) => text.includes(GHCR_SECRET))).toBe(false);
    });

    it("takes a version named by its number as the digest the tag has, never as the tag", () => {
      const box = install();
      const done = box.run(["--version", "0.1.151"]);
      expect(done.status, done.stdout + done.stderr).toBe(0);
      expect(box.cosign()).toEqual([`cosign verify --certificate-identity ${COSIGN_IDENTITY("0.1.151")} --certificate-oidc-issuer ${COSIGN_ISSUER} ${REPO}:v0.1.151`]);
      expect(box.calls().find((call) => call.startsWith("pull"))).toContain(NEW.refs[0]);
      expect(box.env()).toBe(`${ENV}DMZ_IMAGE=${NEW.refs[0]}\n`);
    });

    it("takes an image named by digest only with the version its signature is at, and checks it the same way", () => {
      const box = install();
      const nameless = box.run(["--image", NEW.refs[0]!]);
      expect(nameless.status).toBe(4);
      expect(nameless.said.at(-1)).toBe("An image named by digest needs the version it was released as: ./update.sh --image <image> --version X.Y.Z. Nothing was changed.");
      expect(box.cosign()).toEqual([]);
      const named = box.run(["--image", NEW.refs[0]!, "--version", "0.1.151"]);
      expect(named.status, named.stdout + named.stderr).toBe(0);
      expect(box.cosign()).toEqual([`cosign verify --certificate-identity ${COSIGN_IDENTITY("0.1.151")} --certificate-oidc-issuer ${COSIGN_ISSUER} ${NEW.refs[0]}`]);
    });

    it.each([
      ["another release's workflow run (an older tag)", signature(COSIGN_IDENTITY("0.1.150"), COSIGN_ISSUER, `${REPO}:v0.1.151`, id("2"))],
      ["another workflow of this repository", signature("https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/release.yml@refs/tags/v0.1.151", COSIGN_ISSUER, `${REPO}:v0.1.151`, id("2"))],
      ["another repository's docker.yml", signature("https://github.com/someone-else/DmzBot/.github/workflows/docker.yml@refs/tags/v0.1.151", COSIGN_ISSUER, `${REPO}:v0.1.151`, id("2"))],
      ["a branch, not the release's tag", signature("https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/heads/main", COSIGN_ISSUER, `${REPO}:v0.1.151`, id("2"))],
      ["another issuer", signature(COSIGN_IDENTITY("0.1.151"), "https://accounts.google.com", `${REPO}:v0.1.151`, id("2"))],
      ["another digest", signature(COSIGN_IDENTITY("0.1.151"), COSIGN_ISSUER, `${REPO}:v0.1.151`, id("3"))],
    ])("refuses an image signed with %s, and changes nothing", (_name, signedInstead) => {
      const box = install();
      writeSignatures(box.signedFile, [signedInstead]);
      const refused = box.run();
      unchanged(box, refused);
      expect(refused.said.join("\n")).toContain("is not signed by this repository's docker.yml at v0.1.151, so it is not used.");
      expect(refused.stdout).toContain("no matching signatures");
      // Nothing is tried instead: not the tag, not another digest.
      expect(box.cosign()).toHaveLength(1);
    });

    it("refuses an unsigned image named by tag as well, and --allow-older or --replace-local-build do not lift it", () => {
      const box = install();
      writeSignatures(box.signedFile, []);
      for (const args of [["--version", "0.1.151"], ["--image", NEW.refs[1]!, "--allow-older"], ["--replace-local-build"]]) {
        const refused = box.run(args);
        unchanged(box, refused);
      }
    });

    it("refuses when Docker is not given the token, or the token's file is not there, before checking anything", () => {
      const box = install();
      box.setState({ failLogin: true });
      const denied = box.run();
      unchanged(box, denied);
      expect(denied.stdout).toContain("ghcr.io did not accept the token");
      expect(box.cosign()).toEqual([]);
      const missing = install();
      const none = missing.run([], { env: { DMZ_GHCR_TOKEN_FILE: join(missing.root, "no-such-token") } });
      unchanged(missing, none);
      expect(none.stdout).toContain("There is no GHCR token at");
      expect(missing.cosign()).toEqual([]);
    });

    it("does not use a cosign that is not the approved one, and cannot download another here", () => {
      const box = install();
      writeFileSync(join(box.deploy, "bin", "cosign"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      const refused = box.run();
      unchanged(box, refused);
      expect(refused.stdout).toContain("could not be downloaded");
      expect(readFileSync(join(box.deploy, "bin", "cosign"), "utf8")).toBe("#!/bin/sh\nexit 0\n");
    });

    it("refuses an install that has no lib/verify.sh, which the installer places, and does not skip the check", () => {
      const box = install();
      rmSync(join(box.deploy, "lib", "verify.sh"));
      const refused = box.run();
      unchanged(box, refused);
      expect(refused.said.at(-1)).toContain("lib/verify.sh");
    });

    it("has no way to switch the check off, and leaves the Podman branch out of it", () => {
      const script = readFileSync(SCRIPT, "utf8");
      expect(script).not.toMatch(/DMZ_[A-Z_]*(NO|SKIP|DISABLE)[A-Z_]*VERIF/);
      expect(script).toContain("sai no passo 5.2 da 14-26");
    });
  });
});
