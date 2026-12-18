import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { COSIGN_IDENTITY, COSIGN_ISSUER, FAKE_COSIGN, signature, writeSignatures } from "./fake-cosign.ts";

// The VM's checks of what it runs (2026-12-12-09, Task 5): cosign at a fixed version and checksum, the GHCR token only on
// standard input, and each image's signature by DmzBot's docker.yml at the release's tag, by digest, with no way around.
const ROOT = join(import.meta.dirname, "..", "..");
const LIB = join(ROOT, "deploy", "lib", "verify.sh");
const posix = process.platform !== "win32";
const COSIGN_SHA256 = "318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6";
const IDENTITY = "https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v0.1.151";
const ISSUER = "https://token.actions.githubusercontent.com";
const DIGEST = `sha256:${"a".repeat(64)}`;
const OTHER = `sha256:${"b".repeat(64)}`;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "dmz-verify-"));
  dirs.push(dir);
  mkdirSync(join(dir, "bin"));
  return dir;
}

function stub(dir: string, name: string, body: string) {
  const file = join(dir, "bin", name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
}

/** Runs `script` in sh with deploy/lib/verify.sh loaded and dir/bin first on PATH. */
function run(dir: string, script: string, input?: string) {
  return spawnSync("/bin/sh", ["-c", `. "$LIB" && ${script}`], {
    encoding: "utf8",
    cwd: dir,
    input,
    env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin`, LIB, DIR: dir },
  });
}

/** The shell's word for a value, in single quotes. */
const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

describe.runIf(posix)("cosign on the VM", () => {
  it("is the approved release, downloaded from sigstore's GitHub releases and checked by its sha256", () => {
    const lib = readFileSync(LIB, "utf8");
    expect(lib).toContain("VERIFY_COSIGN_VERSION=v3.1.6");
    expect(lib).toContain(`VERIFY_COSIGN_SHA256=${COSIGN_SHA256}`);
    expect(lib).toContain("https://github.com/sigstore/cosign/releases/download/$VERIFY_COSIGN_VERSION/cosign-linux-amd64");
    // A value the caller's environment sets never replaces the pin.
    expect(lib).not.toMatch(/VERIFY_COSIGN_(?:VERSION|SHA256|URL)=\$\{/);
    const dir = scratch();
    stub(dir, "curl", 'exit 22');
    const env = run(dir, `VERIFY_COSIGN_SHA256=$(printf x | sha256sum | cut -d" " -f1); echo "$VERIFY_COSIGN_SHA256"`);
    expect(env.stdout.trim()).toBe(createHash("sha256").update("x").digest("hex"));
  });

  it("is installed only when what was downloaded has the approved checksum, and refuses otherwise", () => {
    const dir = scratch();
    const calls = join(dir, "curl.calls");
    stub(dir, "uname", 'echo x86_64');
    stub(dir, "curl", `printf '%s\\n' "$*" >>${quote(calls)}; while [ $# -gt 0 ]; do if [ "$1" = -o ]; then printf 'not cosign' >"$2"; fi; shift; done`);
    const dest = join(dir, "lib", "cosign");
    const refused = run(dir, `cosign_install ${quote(dest)}`);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/checksum/);
    expect(existsSync(dest)).toBe(false);
    expect(readFileSync(calls, "utf8")).toContain("https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-linux-amd64");
    expect(readdirSync(dir).filter((name) => name.startsWith("tmp"))).toEqual([]);

    const good = createHash("sha256").update("not cosign").digest("hex");
    const installed = run(dir, `VERIFY_COSIGN_SHA256=${good}; cosign_install ${quote(dest)}`);
    expect(installed.status, installed.stderr).toBe(0);
    expect(readFileSync(dest, "utf8")).toBe("not cosign");
    expect(statSync(dest).mode & 0o777).toBe(0o755);
  });

  it("is not downloaded again while the one installed has the checksum, and is replaced when it has not", () => {
    const dir = scratch();
    const calls = join(dir, "curl.calls");
    stub(dir, "uname", 'echo x86_64');
    stub(dir, "curl", `printf '%s\\n' "$*" >>${quote(calls)}; while [ $# -gt 0 ]; do if [ "$1" = -o ]; then printf 'fresh' >"$2"; fi; shift; done`);
    const dest = join(dir, "cosign");
    writeFileSync(dest, "kept");
    const kept = createHash("sha256").update("kept").digest("hex");
    expect(run(dir, `VERIFY_COSIGN_SHA256=${kept}; cosign_install ${quote(dest)}`).status).toBe(0);
    expect(existsSync(calls)).toBe(false);
    expect(readFileSync(dest, "utf8")).toBe("kept");

    const fresh = createHash("sha256").update("fresh").digest("hex");
    expect(run(dir, `VERIFY_COSIGN_SHA256=${fresh}; cosign_install ${quote(dest)}`).status).toBe(0);
    expect(readFileSync(dest, "utf8")).toBe("fresh");
  });

  it("refuses a machine that is not x86_64, and one where the download fails", () => {
    const dir = scratch();
    stub(dir, "curl", 'exit 22');
    stub(dir, "uname", 'echo aarch64');
    const arm = run(dir, `cosign_install ${quote(join(dir, "cosign"))}`);
    expect(arm.status).not.toBe(0);
    expect(arm.stderr).toMatch(/x86_64/);
    stub(dir, "uname", 'echo x86_64');
    const down = run(dir, `cosign_install ${quote(join(dir, "cosign"))}`);
    expect(down.status).not.toBe(0);
    expect(down.stderr).toMatch(/could not be downloaded/);
    expect(existsSync(join(dir, "cosign"))).toBe(false);
  });

  it("is checked again before each use: cosign_checked fails on any other file", () => {
    const dir = scratch();
    writeFileSync(join(dir, "cosign"), "tampered");
    expect(run(dir, `cosign_checked ${quote(join(dir, "cosign"))}`).status).not.toBe(0);
    expect(run(dir, `cosign_checked ${quote(join(dir, "missing"))}`).status).not.toBe(0);
  });
});

describe.runIf(posix)("the GHCR token", () => {
  const token = () => `ghp_${randomUUID().replaceAll("-", "")}`;

  it("is kept from a file or standard input in a root-only file, and never printed", () => {
    for (const from of ["file", "stdin"] as const) {
      const dir = scratch();
      const secret = token();
      const source = join(dir, "token");
      writeFileSync(source, `${secret}\n`, { mode: 0o600 });
      const dest = join(dir, "etc", "dmzbot", "ghcr-token");
      const result = from === "file" ? run(dir, `ghcr_token_store ${quote(source)} ${quote(dest)}`) : run(dir, `ghcr_token_store - ${quote(dest)}`, `${secret}\n`);
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(dest, "utf8")).toBe(`${secret}\n`);
      expect(statSync(dest).mode & 0o777).toBe(0o600);
      expect(statSync(join(dir, "etc", "dmzbot")).mode & 0o777).toBe(0o700);
      expect(`${result.stdout}${result.stderr}`.includes(secret)).toBe(false);
    }
  });

  it("refuses an empty token, one of more than one line, and one with anything but letters, digits and _", () => {
    for (const bad of ["", "\n", "ghp_one\nghp_two\n", "ghp_x y\n", "ghp_$(id)\n"]) {
      const dir = scratch();
      const dest = join(dir, "ghcr-token");
      const result = run(dir, `ghcr_token_store - ${quote(dest)}`, bad);
      expect(result.status, JSON.stringify(bad)).not.toBe(0);
      expect(existsSync(dest)).toBe(false);
    }
  });

  it("signs Docker in to ghcr.io on standard input: never in an argument, which any process can read", async () => {
    const dir = scratch();
    const secret = token();
    const tokenFile = join(dir, "ghcr-token");
    writeFileSync(tokenFile, `${secret}\n`, { mode: 0o600 });
    const argv = join(dir, "docker.argv");
    const stdin = join(dir, "docker.stdin");
    const started = join(dir, "docker.started");
    // The stub waits, so the test can read every process's command line while the login runs.
    stub(dir, "docker", `printf '%s\\n' "$@" >${quote(argv)}; cat >${quote(stdin)}; : >${quote(started)}; sleep 1`);
    const child = spawn("/bin/sh", ["-c", `. "$LIB" && ghcr_login ${quote(tokenFile)}`], { cwd: dir, env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin`, LIB } });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const deadline = Date.now() + 10_000;
    while (!existsSync(started) && Date.now() < deadline) await new Promise((done) => setTimeout(done, 20));
    expect(existsSync(started), "the login never ran").toBe(true);
    let seen = false;
    for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
      try {
        if (readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(secret)) seen = true;
      } catch {}
    }
    const code = await new Promise<number | null>((done) => child.on("close", done));
    expect(seen, "the token was on a command line").toBe(false);
    expect(code).toBe(0);
    expect(readFileSync(argv, "utf8").split("\n")).toEqual(expect.arrayContaining(["login", "ghcr.io", "--password-stdin"]));
    expect(readFileSync(argv, "utf8").includes(secret)).toBe(false);
    expect(readFileSync(stdin, "utf8").trim()).toBe(secret);
    expect(output.includes(secret)).toBe(false);
  });

  it("says when ghcr.io refuses the token, without the token", () => {
    const dir = scratch();
    const secret = token();
    writeFileSync(join(dir, "ghcr-token"), `${secret}\n`, { mode: 0o600 });
    stub(dir, "docker", `cat >/dev/null; echo "Error response from daemon: denied" >&2; exit 1`);
    const result = run(dir, `ghcr_login ${quote(join(dir, "ghcr-token"))}`);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`.includes(secret)).toBe(false);
  });
});

describe.runIf(posix)("an image's signature", () => {
  /** A cosign stub that keeps its arguments and answers `payload` with `code`. */
  function cosign(dir: string, payload: string, code = 0) {
    const argv = join(dir, "cosign.argv");
    stub(dir, "cosign", `printf '%s\\n' "$@" >${quote(argv)}; printf '%s\\n' ${quote(payload)}; echo "Verification for the image --" >&2; exit ${code}`);
    return argv;
  }
  const payload = (...digests: string[]) =>
    JSON.stringify(digests.map((digest) => ({ critical: { identity: { "docker-reference": "ghcr.io/xxxphenomxxx/dmzbot" }, image: { "docker-manifest-digest": digest }, type: "cosign container image signature" }, optional: null })));

  it("is DmzBot's docker.yml at the release's tag, from GitHub Actions, and gives the image by the digest it verified", () => {
    const dir = scratch();
    const argv = cosign(dir, payload(DIGEST));
    const result = run(dir, `image_verify cosign ghcr.io/xxxphenomxxx/dmzbot:v0.1.151 0.1.151`);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(`ghcr.io/xxxphenomxxx/dmzbot@${DIGEST}`);
    const args = readFileSync(argv, "utf8").trim().split("\n");
    expect(args[0]).toBe("verify");
    expect(args[args.indexOf("--certificate-identity") + 1]).toBe(IDENTITY);
    expect(args[args.indexOf("--certificate-oidc-issuer") + 1]).toBe(ISSUER);
    expect(args.at(-1)).toBe("ghcr.io/xxxphenomxxx/dmzbot:v0.1.151");
    // An exact identity: no pattern, and nothing that skips the transparency log or the certificate's checks.
    expect(args.join(" ")).not.toMatch(/regexp|insecure|ignore|offline|allow-http|skip/);
  });

  it("refuses when cosign does, with cosign's reason and no image", () => {
    const dir = scratch();
    stub(dir, "cosign", `echo "Error: no matching signatures: none of the expected identities matched" >&2; exit 1`);
    const result = run(dir, `image_verify cosign ghcr.io/xxxphenomxxx/dmzbot:v0.1.151 0.1.151`);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("no matching signatures");
  });

  it("refuses an answer without a digest, or with more than one", () => {
    for (const answer of ["[]", "not json", payload(DIGEST, OTHER)]) {
      const dir = scratch();
      cosign(dir, answer);
      const result = run(dir, `image_verify cosign ghcr.io/xxxphenomxxx/dmzbot:v0.1.151 0.1.151`);
      expect(result.status, answer).not.toBe(0);
      expect(result.stdout).toBe("");
    }
  });

  it("takes an image named by digest only when that is the digest verified", () => {
    const dir = scratch();
    cosign(dir, payload(DIGEST));
    const same = run(dir, `image_verify cosign ghcr.io/xxxphenomxxx/dmzbot@${DIGEST} 0.1.151`);
    expect(same.status, same.stderr).toBe(0);
    expect(same.stdout.trim()).toBe(`ghcr.io/xxxphenomxxx/dmzbot@${DIGEST}`);
    const other = run(dir, `image_verify cosign ghcr.io/xxxphenomxxx/dmzbot@${OTHER} 0.1.151`);
    expect(other.status).not.toBe(0);
    expect(other.stdout).toBe("");
  });

  it("refuses a version that is not one, before asking cosign", () => {
    for (const version of ["", "latest", "0.1", "0.1.151; id", "v0.1.151"]) {
      const dir = scratch();
      const argv = cosign(dir, payload(DIGEST));
      const result = run(dir, `image_verify cosign ghcr.io/xxxphenomxxx/dmzbot:v0.1.151 ${quote(version)}`);
      expect(result.status, version).not.toBe(0);
      expect(existsSync(argv), version).toBe(false);
    }
  });
});

// The stand-in answers like cosign with an exact identity: only a signature recorded for the same workflow, tag, issuer and
// digest passes, so these show what image_verify asks for, and that it takes nothing else for an answer.
describe.runIf(posix)("an image's signature, against a cosign that is as exact as the real one", () => {
  const REPO = "ghcr.io/xxxphenomxxx/dmzbot";
  /** A VM with `signed` as the only signatures that exist; the verification runs as `cosign` on PATH. */
  function vm(signed: string[]) {
    const dir = scratch();
    stub(dir, "cosign", FAKE_COSIGN.split("\n").slice(1).join("\n"));
    writeSignatures(join(dir, "signed"), signed);
    const verify = (image: string, version = "0.1.151") => {
      const result = spawnSync("/bin/sh", ["-c", `. "$LIB" && image_verify cosign ${quote(image)} ${quote(version)}`], {
        encoding: "utf8", cwd: dir,
        env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin`, LIB, FAKE_COSIGN_SIGNED: join(dir, "signed"), FAKE_COSIGN_LOG: join(dir, "cosign.log") },
      });
      return result;
    };
    return { dir, verify, calls: () => (existsSync(join(dir, "cosign.log")) ? readFileSync(join(dir, "cosign.log"), "utf8").trim().split("\n") : []) };
  }
  const released = signature(COSIGN_IDENTITY("0.1.151"), COSIGN_ISSUER, `${REPO}:v0.1.151`, DIGEST);

  it("passes what the release's workflow signed, by tag or by digest, and gives back the digest", () => {
    const box = vm([released]);
    const byTag = box.verify(`${REPO}:v0.1.151`);
    expect(byTag.status, byTag.stderr).toBe(0);
    expect(byTag.stdout.trim()).toBe(`${REPO}@${DIGEST}`);
    const byDigest = box.verify(`${REPO}@${DIGEST}`);
    expect(byDigest.status, byDigest.stderr).toBe(0);
    expect(byDigest.stdout.trim()).toBe(`${REPO}@${DIGEST}`);
  });

  it.each([
    ["another identity: the same workflow at another release's tag", signature(COSIGN_IDENTITY("0.1.150"), COSIGN_ISSUER, `${REPO}:v0.1.151`, DIGEST)],
    ["another identity: another workflow of the repository", signature("https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/release.yml@refs/tags/v0.1.151", COSIGN_ISSUER, `${REPO}:v0.1.151`, DIGEST)],
    ["another identity: another repository", signature("https://github.com/Evil/DmzBot/.github/workflows/docker.yml@refs/tags/v0.1.151", COSIGN_ISSUER, `${REPO}:v0.1.151`, DIGEST)],
    ["another identity: a branch", signature("https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/heads/main", COSIGN_ISSUER, `${REPO}:v0.1.151`, DIGEST)],
    ["another issuer", signature(COSIGN_IDENTITY("0.1.151"), "https://accounts.google.com", `${REPO}:v0.1.151`, DIGEST)],
  ])("refuses %s, and gives no image", (_name, other) => {
    const box = vm([other]);
    for (const image of [`${REPO}:v0.1.151`, `${REPO}@${DIGEST}`]) {
      const refused = box.verify(image);
      expect(refused.status, image).not.toBe(0);
      expect(refused.stdout, image).toBe("");
      expect(refused.stderr).toContain("no matching signatures");
      expect(refused.stderr).toContain(`is not signed by this repository's docker.yml at v0.1.151, so it is not used.`);
    }
  });

  it("refuses a digest nobody signed even when its tag is signed, and does not fall back to the tag", () => {
    const box = vm([released]);
    const refused = box.verify(`${REPO}@${OTHER}`);
    expect(refused.status).not.toBe(0);
    expect(refused.stdout).toBe("");
    expect(box.calls()).toHaveLength(1);
  });

  it("asks only once, and nothing else is tried after a no", () => {
    const box = vm([]);
    expect(box.verify(`${REPO}:v0.1.151`).status).not.toBe(0);
    expect(box.calls()).toHaveLength(1);
    const lib = readFileSync(LIB, "utf8");
    // No loop over other names, no variable that names another way in, no switch.
    expect(lib).not.toMatch(/--insecure|--allow-|--offline|--ignore|--skip|VERIFY_(?:SKIP|DISABLE|NO)/i);
    expect(lib).not.toMatch(/\|\| *return 0|\|\| *true/);
  });
});
