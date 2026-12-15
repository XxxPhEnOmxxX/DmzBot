import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// The edge of a company's VM (2026-12-12-09, Tarefa 3): one Caddyfile template, written into the server's Caddyfile from
// the install's parameters by one function that deploy/install.sh and deploy/update.sh share.
const ROOT = join(import.meta.dirname, "..", "..");
const TEMPLATE = join(ROOT, "deploy", "caddy", "Caddyfile.template");
const LIB = join(ROOT, "deploy", "lib", "caddyfile.sh");
const posix = process.platform !== "win32";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const PARAMS = "DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_RATE_EVENTS=20\nEDGE_RATE_WINDOW=1m\n";

/** Runs caddyfile_write on a parameters file of `params`: the Caddyfile it wrote, or its refusal. */
function render(params: string) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-caddyfile-"));
  dirs.push(dir);
  writeFileSync(join(dir, "install.env"), params);
  const out = join(dir, "Caddyfile");
  const result = spawnSync("/bin/sh", ["-c", `. "$1" && caddyfile_write "$2" "$3" "$4"`, "sh", LIB, TEMPLATE, join(dir, "install.env"), out], {
    encoding: "utf8",
    cwd: dir,
    env: { PATH: "/usr/bin:/bin" },
  });
  return { ...result, caddyfile: existsSync(out) ? readFileSync(out, "utf8") : null, left: readdirSync(dir).sort() };
}

/** The Caddyfile's lines without comments or indentation: what Caddy reads. */
const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));

describe("the Caddyfile template", () => {
  const template = readFileSync(TEMPLATE, "utf8");
  const read = lines(template);

  // E5: only the VM's copies count. deploy/podman/ and deploy/local/ leave at step 5.2 of 2026-12-14-26; deploy/fly/ stays.
  it("is the VM's only Caddyfile in the repository: no deploy/Caddyfile, and no copy inside install.sh or update.sh", () => {
    const tracked = spawnSync("git", ["ls-files", "--", "deploy/Caddyfile"], { cwd: ROOT, encoding: "utf8" });
    expect(tracked.status).toBe(0);
    expect(tracked.stdout).toBe("");
    for (const script of ["install.sh", "update.sh"]) {
      const text = readFileSync(join(ROOT, "deploy", script), "utf8");
      expect(text, script).not.toMatch(/<<-?\s*'?CADDY/);
      expect(text, script).not.toContain("reverse_proxy");
    }
  });

  it("turns the admin API off, names the ACME e-mail and trusts no proxy's X-Forwarded-For", () => {
    // The WAF runs first in each handle block it is in, before the proxy (Caddy orders a handle's directives itself).
    expect(read.slice(0, 8)).toEqual(["{", "admin off", "email {$ACME_EMAIL}", "order coraza_waf first", "servers {", "trusted_proxies static", "}", "}"]);
  });

  it("sends HSTS and refuses addresses outside the list, only in the lines the list keeps", () => {
    expect(read).toContain('header Strict-Transport-Security "max-age=31536000"');
    const begin = template.indexOf("# only with ALLOWED_IPS: begin");
    const end = template.indexOf("# only with ALLOWED_IPS: end");
    expect(begin).toBeGreaterThan(0);
    expect(lines(template.slice(begin, end))).toEqual(["@blocked not remote_ip {$ALLOWED_IPS}", "respond @blocked 403"]);
    expect(template.indexOf("{$ALLOWED_IPS}")).toBeGreaterThan(begin);
    expect(template.lastIndexOf("{$ALLOWED_IPS}")).toBeLessThan(end);
  });

  it("limits each IP on sign-in, the hooks and the pages, by the parameters", () => {
    const limit = template.slice(template.indexOf("rate_limit {"), template.indexOf("# The WAF"));
    for (const zone of ["identity", "hooks", "pages"]) expect(limit).toContain(`zone ${zone} {`);
    expect(limit).toContain("path /api/identity/*");
    expect(limit).toContain("path /hooks/*");
    expect(limit).toContain("not path /api/* /hooks/* /assets/*");
    expect(limit.match(/key \{remote_host\}/g)).toHaveLength(3);
    expect(limit.match(/events \{\$EDGE_RATE_EVENTS\}/g)).toHaveLength(3);
    expect(limit.match(/window \{\$EDGE_RATE_WINDOW\}/g)).toHaveLength(3);
  });

  it("runs the WAF by route (Q54): off on the stream, the app's files and the health probe; detection only on the signed-in API; blocking elsewhere", () => {
    expect(read).toContain("@nowaf path /api/events /api/health /api/health/engines /assets/*");
    expect(template).toMatch(/@detect \{\n\t+path \/api\/\*\n\t+not path \/api\/identity\/\* \/api\/brand\n\t+\}/);
    const handles = [...template.matchAll(/^\t\thandle( @\w+| \/hooks\/\*)? \{\n([\s\S]*?)^\t\t\}/gm)].map((m) => [m[1]?.trim() ?? "", lines(m[2]!)] as const);
    expect(handles.map(([on]) => on)).toEqual(["@nowaf", "@detect", "/hooks/*", ""]);
    const [nowaf, detect, hooks, rest] = handles.map(([, body]) => body);
    expect(nowaf).toEqual(["import proxy"]);
    expect(detect).toEqual(["import waf DetectionOnly", "import proxy"]);
    expect(hooks).toEqual(["import waf On", "reverse_proxy unix//run/dmzbot/hooks.sock"]);
    expect(rest).toEqual(["import waf On", "import proxy"]);
    expect(template).toContain("load_owasp_crs");
    expect(template).toContain("SecRuleEngine {args[0]}");
    expect(template).toContain("Include @owasp_crs/*.conf");
  });

  it("proxies the server's socket as before: events stream as they come, compression is Caddy's", () => {
    const proxy = template.slice(template.indexOf("(proxy) {"), template.indexOf("(waf) {"));
    expect(lines(proxy)).toEqual(["(proxy) {", "reverse_proxy unix//run/dmzbot/http.sock {", "flush_interval -1", "header_up -Accept-Encoding", "}", "}"]);
  });

  it("names no value of its own: every one comes from the parameters", () => {
    const names = [...new Set([...template.matchAll(/\{\$(\w+)\}/g)].map((m) => m[1]))].sort();
    expect(names).toEqual(["ACME_EMAIL", "ALLOWED_IPS", "DOMAIN", "EDGE_RATE_EVENTS", "EDGE_RATE_WINDOW"]);
  });
});

describe.runIf(posix)("caddyfile_write (deploy/lib/caddyfile.sh)", () => {
  it("writes each parameter in, and leaves the list's lines out when there is no list", () => {
    const result = render(PARAMS);
    expect(result.status, result.stderr).toBe(0);
    const text = result.caddyfile!;
    expect(text).not.toContain("{$");
    expect(text).not.toContain("remote_ip");
    expect(text, "as caddy fmt leaves it: no blank line where the list's lines were").not.toMatch(/route \{\n\s*\n/);
    expect(text).not.toContain("only with ALLOWED_IPS");
    // Its own heading, not the template's: where it comes from, and that install.env is where a change goes.
    expect(text.split("\n")[0]).toBe("# Written by DmzBot's installer (deploy/install.sh) from Caddyfile.template and install.env, and written again");
    expect(text).not.toContain("the only Caddyfile");
    expect(text.split("\n").findIndex((line) => line === "{")).toBeGreaterThan(0);
    expect(lines(text)).toContain("email ops@acme.example");
    expect(lines(text)).toContain("dmz.acme.example {");
    expect(text.match(/events 20\n/g)).toHaveLength(3);
    expect(text.match(/window 1m\n/g)).toHaveLength(3);
    expect(result.left).toEqual(["Caddyfile", "install.env"]);
  });

  it("keeps the list's lines with the list, quoted or not", () => {
    for (const list of ['"203.0.113.7 198.51.100.0/24 2001:db8::/32"', "'203.0.113.7 198.51.100.0/24 2001:db8::/32'", "203.0.113.7 198.51.100.0/24 2001:db8::/32"]) {
      const result = render(`${PARAMS}ALLOWED_IPS=${list}\n`);
      expect(result.status, result.stderr).toBe(0);
      expect(lines(result.caddyfile!)).toContain("@blocked not remote_ip 203.0.113.7 198.51.100.0/24 2001:db8::/32");
      expect(lines(result.caddyfile!)).toContain("respond @blocked 403");
    }
  });

  it("takes a name of one label, as CI's localhost: the installer is the one that asks for a full domain", () => {
    const result = render("DOMAIN=localhost\nACME_EMAIL=ci@example.com\n");
    expect(result.status, result.stderr).toBe(0);
    expect(lines(result.caddyfile!)).toContain("localhost {");
  });

  it("takes the edge limit's defaults when install.env has none", () => {
    const result = render("DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\n");
    expect(result.status, result.stderr).toBe(0);
    expect(result.caddyfile!.match(/events 20\n/g)).toHaveLength(3);
    expect(result.caddyfile!.match(/window 1m\n/g)).toHaveLength(3);
  });

  it("refuses a value that could write Caddyfile of its own, and writes nothing", () => {
    for (const [params, says] of [
      ["ACME_EMAIL=ops@acme.example\n", "install.env has no DOMAIN."],
      ["DOMAIN=dmz.acme.example\n", "install.env has no ACME_EMAIL."],
      ["DOMAIN=dmz.acme.example {\nACME_EMAIL=ops@acme.example\n", "DOMAIN in install.env is not a name like dmz.example.com."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example }\n", "ACME_EMAIL in install.env is not an e-mail address."],
      [`${PARAMS}ALLOWED_IPS=203.0.113.7 } respond 200\n`, "ALLOWED_IPS in install.env is not a list of addresses like 203.0.113.7 198.51.100.0/24."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_RATE_EVENTS=lots\n", "EDGE_RATE_EVENTS in install.env is not a whole number above 0."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_RATE_WINDOW=1 m\n", "EDGE_RATE_WINDOW in install.env is not a time like 1m or 30s."],
    ] as const) {
      const result = render(params);
      expect(result.status, params).not.toBe(0);
      expect(result.stderr.trim(), params).toBe(says);
      expect(result.left, params).toEqual(["install.env"]);
    }
  });

  it("reads install.env as data: a line that would run as shell is only a value", () => {
    const result = render(`${PARAMS}ALLOWED_IPS=$(touch pwned)\n`);
    expect(result.status).not.toBe(0);
    expect(result.left).toEqual(["install.env"]);
  });
});
