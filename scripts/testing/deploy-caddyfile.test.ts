import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { PUBLIC_IDENTITY_POSTS } from "../../server/identity/route-permissions.ts";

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

const PARAMS = "DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_AUTH_RATE_EVENTS=30\nEDGE_AUTH_RATE_WINDOW=1m\nEDGE_PAGE_RATE_EVENTS=1200\nEDGE_PAGE_RATE_WINDOW=1m\n";
/** The two zones of the per-IP limit, as written: the identity's public writes, then the wide one against floods. */
const zones = (text: string) => [...text.matchAll(/zone (\w+) \{([\s\S]*?)\n\t{3}\}/g)].map((m) => [m[1]!, lines(m[2]!)] as const);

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

  // E5: only the VM's copies count.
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
    expect(read.slice(0, 8)).toEqual(["{", "admin off", "email {$ACME_EMAIL}", "order coraza_waf first", "servers {", "trusted_proxies static", "}", "log default {"]);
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

  // The orchestrator's decision on the edge limit (2026-12-16): 20 a minute per IP on sign-in and the pages stops a company
  // behind one NAT address. The tight limit is for the identity's public writes alone; everything else has a wide one.
  it("limits each IP tightly only on the identity's public writes, and widely on the rest, by the parameters", () => {
    const limit = template.slice(template.indexOf("rate_limit {"), template.indexOf("# The WAF"));
    const [writes, flood, ...more] = zones(limit);
    expect(more).toEqual([]);
    expect(writes![0]).toBe("identity_writes");
    expect(writes![1]).toEqual(["match {", "method POST", `path ${PUBLIC_IDENTITY_POSTS.join(" ")}`, "}", "key {remote_host}", "events {$EDGE_AUTH_RATE_EVENTS}", "window {$EDGE_AUTH_RATE_WINDOW}"]);
    expect(flood![0]).toBe("flood");
    expect(flood![1]).toEqual(["match {", "not path /assets/*", "}", "key {remote_host}", "events {$EDGE_PAGE_RATE_EVENTS}", "window {$EDGE_PAGE_RATE_WINDOW}"]);
    // GET /api/identity/me opens every load of the app: it is under the wide limit only.
    expect(PUBLIC_IDENTITY_POSTS).not.toContain("/api/identity/me");
  });

  it("runs the WAF by route (Q54): off on the stream, the app's files and the health probe; detection only on the signed-in API; blocking elsewhere", () => {
    expect(read).toContain("@nowaf path /api/events /api/health /api/health/engines /assets/*");
    expect(template).toMatch(/@detect \{\n\t+path \/api\/\*\n\t+not path \/api\/identity\/\* \/api\/brand\n\t+\}/);
    const handles = [...template.matchAll(/^\t\thandle( @\w+| \/hooks\/\*)? \{\n([\s\S]*?)^\t\t\}/gm)].map((m) => [m[1]?.trim() ?? "", lines(m[2]!)] as const);
    expect(handles.map(([on]) => on)).toEqual(["@nowaf", "@detect_secret", "@detect", "/hooks/*", "@secret", ""]);
    const [nowaf, detectSecret, detect, hooks, secret, rest] = handles.map(([, body]) => body);
    expect(nowaf).toEqual(["import proxy"]);
    expect(detect).toEqual(["import waf DetectionOnly", "import proxy"]);
    expect(detectSecret).toEqual(["import waf_quiet DetectionOnly", "import proxy"]);
    expect(secret).toEqual(["import waf_quiet On", "import proxy"]);
    expect(hooks).toEqual(["import waf_but_body_quiet", "import waf_quiet DetectionOnly", "reverse_proxy unix//run/dmzbot/hooks.sock"]);
    expect(rest).toEqual(["import waf On", "import proxy"]);
    expect(template).toContain("load_owasp_crs");
    expect(template).toContain("SecRuleEngine {args[0]}");
    expect(template).toContain("Include @owasp_crs/*.conf");
  });

  // Q529: ordinary messages carry code, logs and addresses, which the rules take for attacks.
  it("on the hooks alone, blocks by everything but the body, and only records what the body matches", () => {
    const snippet = (name: string) => lines(template.slice(template.indexOf(`(${name}) {`), template.indexOf("\n}\n", template.indexOf(`(${name}) {`))));
    const rules = snippet("waf"), butBody = snippet("waf_but_body");
    // The same rules, blocking, with two differences: this one does not read the body, and takes plain text (Q556) beside
    // the types the rules take by themselves. The other, which reads the body, only records.
    const types = `SecAction "id:900220,phase:1,pass,t:none,nolog,setvar:'tx.allowed_request_content_type=|application/x-www-form-urlencoded| |multipart/form-data| |text/xml| |application/xml| |application/soap+xml| |application/json| |text/plain|'"`;
    expect(butBody).toEqual(["(waf_but_body) {", ...rules.slice(1).flatMap((line) => line === "SecRuleEngine {args[0]}" ? ["SecRuleEngine On", "SecRequestBodyAccess Off"]
      : line === "Include @crs-setup.conf.example" ? [line, types] : [line])]);
    expect(template.match(/^\s*[^#\s].*text\/plain/gm), "once in each of the two copies").toHaveLength(2);
    expect(lines(render(PARAMS).caddyfile!)).toContain(types);
    expect(rules.join("\n")).not.toContain("SecRequestBodyAccess");
    expect(read.filter((line) => line === "import waf_but_body_quiet")).toHaveLength(1);
    expect(template.match(/SecRequestBodyAccess/g)).toHaveLength(2);
  });

  // Security (2026-12-27-65): a rule's message quotes the address. Where the address holds a secret the same rules say
  // nothing, and go on blocking: the one difference is `nolog`, which is not a disruptive action.
  it("has for the routes with a secret the same rules, only silent", () => {
    const snippet = (name: string) => lines(template.slice(template.indexOf(`(${name}) {`), template.indexOf("\n}\n", template.indexOf(`(${name}) {`))));
    for (const name of ["waf", "waf_but_body"]) {
      expect(snippet(`${name}_quiet`), name).toEqual([`(${name}_quiet) {`, ...snippet(name).slice(1).flatMap((line) => line.startsWith("SecRuleEngine ") ? ['SecRuleUpdateActionById 1-999999999 "nolog"', line] : [line])]);
    }
  });

  it("proxies the server's socket as before: events stream as they come, compression is Caddy's", () => {
    const proxy = template.slice(template.indexOf("(proxy) {"), template.indexOf("(waf) {"));
    expect(lines(proxy)).toEqual(["(proxy) {", "reverse_proxy unix//run/dmzbot/http.sock {", "flush_interval -1", "header_up -Accept-Encoding", "}", "}"]);
  });

  it("names no value of its own: every one comes from the parameters", () => {
    const names = [...new Set([...template.matchAll(/\{\$(\w+)\}/g)].map((m) => m[1]))].sort();
    expect(names).toEqual(["ACME_EMAIL", "ALLOWED_IPS", "DOMAIN", "EDGE_AUTH_RATE_EVENTS", "EDGE_AUTH_RATE_WINDOW", "EDGE_PAGE_RATE_EVENTS", "EDGE_PAGE_RATE_WINDOW"]);
  });
});

// Security invariant: no secret in Caddy's log. A public page's address is its only secret (ADR 0026), a webhook or an
// event channel carries its secret in the address, the query or a header the flow names, and a sign-in returns with its
// code in the query. Caddy writes a request's URI and headers into its log when a request fails. Runs the template's own `log` block in a real Caddy; the image's WAF module is not needed for this.
const hasCaddy = posix && spawnSync("caddy", ["version"]).status === 0;
const freePort = () => new Promise<number>((resolve) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address() as { port: number };
    server.close(() => resolve(port));
  });
});

describe.runIf(hasCaddy)("the edge's log and the secrets a request carries", () => {
  it("writes a failed request without any secret of its address, query or headers", async () => {
    const template = render(PARAMS).caddyfile!;
    const logBlock = /^\tlog default \{\n[\s\S]*?^\t\}\n/m.exec(template)?.[0] ?? "";
    const dir = mkdtempSync(join(tmpdir(), "dmz-caddylog-"));
    dirs.push(dir);
    const port = await freePort();
    writeFileSync(join(dir, "Caddyfile"), `{\n\tadmin off\n\tauto_https off\n${logBlock}}\nhttp://127.0.0.1:${port} {\n\treverse_proxy unix//${join(dir, "absent.sock")}\n}\n`);
    const caddy = spawn("caddy", ["run", "--config", join(dir, "Caddyfile"), "--adapter", "caddyfile"], { env: { PATH: process.env.PATH, HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir } });
    let log = "";
    caddy.stderr.on("data", (chunk) => { log += chunk; });
    const address = "Zm9vYmFyYmF6cXV4_-0123";
    const sent: [string, Record<string, string>?][] = [
      [`/p/${address}/data.csv?q=1`],
      ["/hooks/wh_one/S3CRETpath"],
      ["/hooks/ch_two/S3CRETchannel?a=1"],
      ["/hooks/ch_three?hub.mode=subscribe&hub.verify_token=S3CRETverify&hub.challenge=9"],
      ["/hooks/mg_four?hub.mode=subscribe&hub.verify_token=S3CRETcalls&hub.challenge=9"],
      ["/mcp-oauth/callback?code=S3CRETcode&state=S3CRETstate"],
      ["/api/events?since=4&ticket=S3CRETticket"],
      ["/hooks/api/bots/helper/messages", { "x-dmzbot-secret": "S3CRETheader", "x-channel-key": "S3CRETnamed" }],
    ];
    try {
      await expect.poll(async () => (await fetch(`http://127.0.0.1:${port}/`).catch(() => null))?.status, { timeout: 15_000 }).toBe(502);
      for (const [path, headers] of sent) expect((await fetch(`http://127.0.0.1:${port}${path}`, { headers })).status).toBe(502);
      await expect.poll(() => log, { timeout: 5_000 }).toContain("/hooks/api/bots/helper/messages");
    } finally {
      caddy.kill();
    }
    expect(log).toContain('"uri":"/p/redacted/data.csv?q=1"');
    expect(log).toContain('"uri":"/hooks/wh_one/redacted"');
    expect(log).toContain('"uri":"/hooks/ch_two/redacted"');
    expect(log).toContain('"uri":"/hooks/ch_three?redacted"');
    expect(log).toContain('"uri":"/hooks/mg_four?redacted"');
    expect(log).toContain('"uri":"/mcp-oauth/callback?code=redacted&state=redacted"');
    expect(log).toContain('"uri":"/api/events?since=4&ticket=redacted"');
    expect(log).not.toContain(address);
    expect(log).not.toContain("S3CRET");
  }, 30_000);

  // The WAF module's own line for a request it blocks ("WAF rule violation detected", coraza-caddy v2.7.0) has the address
  // in a `uri` field of its own, outside `request`. Caddy's rewrite writes a field of that name too, at debug level.
  it("writes no secret in a line that has the address in a field of its own (2026-12-27-65)", async () => {
    const logBlock = /^\tlog default \{\n[\s\S]*?^\t\}\n/m.exec(render(PARAMS).caddyfile!)?.[0] ?? "";
    const dir = mkdtempSync(join(tmpdir(), "dmz-caddylog-"));
    dirs.push(dir);
    const port = await freePort();
    writeFileSync(join(dir, "Caddyfile"), `{\n\tadmin off\n\tauto_https off\n${logBlock.replace("{\n", "{\n\t\tlevel DEBUG\n")}}\nhttp://127.0.0.1:${port} {\n\trewrite * ?{query}&seen=1\n\trespond 204\n}\n`);
    const caddy = spawn("caddy", ["run", "--config", join(dir, "Caddyfile"), "--adapter", "caddyfile"], { env: { PATH: process.env.PATH, HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir } });
    let log = "";
    caddy.stderr.on("data", (chunk) => { log += chunk; });
    const own = () => log.split("\n").filter((line) => line.includes('"rewrote request"')).map((line) => (JSON.parse(line) as { uri: string }).uri);
    try {
      await expect.poll(async () => (await fetch(`http://127.0.0.1:${port}/`).catch(() => null))?.status, { timeout: 15_000 }).toBe(204);
      for (const path of ["/p/Zm9vYmFyYmF6cXV4_-0123/data.csv?q=1", "/hooks/wh_one/S3CRETpath?a=1", "/mcp-oauth/callback?code=S3CRETcode&state=S3CRETstate"]) await fetch(`http://127.0.0.1:${port}${path}`);
      await expect.poll(own, { timeout: 5_000 }).toEqual(expect.arrayContaining([expect.stringContaining("/mcp-oauth/callback")]));
    } finally {
      caddy.kill();
    }
    expect(own().slice(-3)).toEqual(["/p/redacted/data.csv?q=1&seen=1", "/hooks/wh_one/redacted", "/mcp-oauth/callback?code=redacted&state=redacted&seen=1"]);
  }, 30_000);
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
    expect(zones(text).map(([zone, body]) => [zone, body.slice(-2)])).toEqual([["identity_writes", ["events 30", "window 1m"]], ["flood", ["events 1200", "window 1m"]]]);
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
    expect(zones(result.caddyfile!).map(([zone, body]) => [zone, body.slice(-2)])).toEqual([["identity_writes", ["events 30", "window 1m"]], ["flood", ["events 1200", "window 1m"]]]);
    const own = render("DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_AUTH_RATE_EVENTS=60\nEDGE_AUTH_RATE_WINDOW=30s\nEDGE_PAGE_RATE_EVENTS=5000\nEDGE_PAGE_RATE_WINDOW=2m\n");
    expect(zones(own.caddyfile!).map(([zone, body]) => [zone, body.slice(-2)])).toEqual([["identity_writes", ["events 60", "window 30s"]], ["flood", ["events 5000", "window 2m"]]]);
  });

  it("refuses a value that could write Caddyfile of its own, and writes nothing", () => {
    for (const [params, says] of [
      ["ACME_EMAIL=ops@acme.example\n", "install.env has no DOMAIN."],
      ["DOMAIN=dmz.acme.example\n", "install.env has no ACME_EMAIL."],
      ["DOMAIN=dmz.acme.example {\nACME_EMAIL=ops@acme.example\n", "DOMAIN in install.env is not a name like dmz.example.com."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example }\n", "ACME_EMAIL in install.env is not an e-mail address."],
      [`${PARAMS}ALLOWED_IPS=203.0.113.7 } respond 200\n`, "ALLOWED_IPS in install.env is not a list of addresses like 203.0.113.7 198.51.100.0/24."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_AUTH_RATE_EVENTS=lots\n", "EDGE_AUTH_RATE_EVENTS in install.env is not a whole number above 0."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_PAGE_RATE_EVENTS=0\n", "EDGE_PAGE_RATE_EVENTS in install.env is not a whole number above 0."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_AUTH_RATE_WINDOW=1 m\n", "EDGE_AUTH_RATE_WINDOW in install.env is not a time like 1m or 30s."],
      ["DOMAIN=dmz.acme.example\nACME_EMAIL=ops@acme.example\nEDGE_PAGE_RATE_WINDOW=}\n", "EDGE_PAGE_RATE_WINDOW in install.env is not a time like 1m or 30s."],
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

// Which rules each address meets, in a real Caddy: the template's own matchers and handle blocks, each import of the WAF
// replaced by a header with its name, since this Caddy has no WAF.
describe.runIf(hasCaddy)("the rules an address of the edge meets", () => {
  it("is silent about every address that holds a secret, and only about those and the hooks", async () => {
    const written = render(PARAMS).caddyfile!;
    const routes = written.slice(written.indexOf("\t\t@nowaf "), written.lastIndexOf("\n\t}\n}"))
      .replace(/import (waf\w*)(?: (\w+))?/g, (_all, name: string, engine?: string) => `header +X-Waf ${name}${engine ? `.${engine}` : ""}`)
      .replace(/import proxy|reverse_proxy [^\n]*/g, "respond 204");
    const dir = mkdtempSync(join(tmpdir(), "dmz-caddyroutes-"));
    dirs.push(dir);
    const port = await freePort();
    writeFileSync(join(dir, "Caddyfile"), `{\n\tadmin off\n\tauto_https off\n}\nhttp://127.0.0.1:${port} {\n\troute {\n${routes}\n\t}\n}\n`);
    const caddy = spawn("caddy", ["run", "--config", join(dir, "Caddyfile"), "--adapter", "caddyfile"], { env: { PATH: process.env.PATH, HOME: dir, XDG_DATA_HOME: dir, XDG_CONFIG_HOME: dir } });
    const met = async (path: string) => (await fetch(`http://127.0.0.1:${port}${path}`)).headers.get("x-waf");
    try {
      await expect.poll(() => met("/").catch(() => undefined), { timeout: 15_000 }).toBe("waf.On");
      const silent = "waf_quiet.On";
      for (const [path, rules] of [
        ["/hooks/wh_one/S3CRET", "waf_but_body_quiet, waf_quiet.DetectionOnly"], ["/hooks/wh_one?code=1", "waf_but_body_quiet, waf_quiet.DetectionOnly"],
        ["/p/abc", silent], ["/P/abc", silent], ["/?code=1", silent], ["/?a=1&state=2", silent], ["/x?ticket=1&b=%zz", silent], ["/api/identity/x?code=1", silent],
        ["/api/x?code=1", "waf_quiet.DetectionOnly"], ["/api/x", "waf.DetectionOnly"], ["/?postcode=1", "waf.On"], ["/?x=code", "waf.On"],
        ["/api/events?ticket=1", null], ["/assets/a.js?code=1", null],
      ] as const) expect(await met(path), path).toBe(rules);
    } finally {
      caddy.kill();
    }
  }, 30_000);
});
