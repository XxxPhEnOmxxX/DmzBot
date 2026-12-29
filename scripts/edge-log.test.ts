import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { hide, leaks, missing, requests } from "./testing/edge-log-secrets.mjs";

// The proof that no secret of an address reaches the log of the VM's edge (2026-12-27-65). It needs Docker and the
// edge's own image, so it runs by hand on GitHub; here is what keeps it by hand, and what reads the log.
const file = new URL("../.github/workflows/edge-log.yml", import.meta.url);

describe("the workflow of the proof", () => {
  it("starts only when a person starts it, may only read, and takes no secret of the repository", () => {
    expect(existsSync(file), "no .github/workflows/edge-log.yml").toBe(true);
    const text = readFileSync(file, "utf8"), workflow = parse(text);
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(text).not.toMatch(/\$\{\{[^}]*\b(?:secrets\b|github\.token)/u);
    const jobs = Object.values(workflow.jobs) as { permissions?: unknown; "timeout-minutes"?: number; steps: { run?: string }[] }[];
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.permissions).toBeUndefined();
    expect(jobs[0]!["timeout-minutes"]).toBeLessThanOrEqual(30);
    expect(jobs[0]!.steps.flatMap(({ run }) => run ?? [])).toEqual(["docker build -t dmzbot-caddy:edge-log deploy/caddy", "scripts/testing/edge-log-secrets.sh dmzbot-caddy:edge-log"]);
  });
});

describe("what reads the edge's log", () => {
  const made = () => {
    const secrets = new Map<string, string>();
    let next = 0;
    const asked = requests((route) => { const secret = (++next).toString(16).repeat(48).slice(0, 48); secrets.set(route, secret); return secret; });
    return { asked, secrets };
  };
  const line = (entry: object) => JSON.stringify({ level: "error", ...entry });
  const message = (uri: string) => line({ msg: `Coraza: Warning. XSS [id "941100"] [uri "${uri}"]` });

  it("says the route, the field and the rule of a secret that was written, and never the secret", () => {
    const { secrets } = made(), hook = secrets.get("/hooks/*")!, code = secrets.get("?code=")!;
    const lines = [message(`/hooks/wh_teste/${hook}?x=1`), line({ msg: "handled", request: { headers: { Referer: [`https://localhost/?code=${code.slice(0, 20)}`] } } }), `panic at /hooks/wh_teste/${hook}`];
    const found = leaks(lines, secrets);
    expect(found).toEqual(["/hooks/*: a rule's message, in msg (rules 941100)", "?code=: request>headers>Referer>[]", "/hooks/*: a line that is not JSON"]);
    for (const text of [...found, ...lines.map((one) => hide(one, secrets))]) for (const secret of secrets.values()) expect(text).not.toContain(secret.slice(0, 12));
    expect(hide(lines[1]!, secrets), "one cut short too").toContain("code=[secret]\"");
    expect(leaks([message("/?control=page")], secrets)).toEqual([]);
  });

  it("proves nothing without the lines of what was blocked and the messages of the routes with no secret", () => {
    const { asked } = made();
    const blocked = asked.flatMap(({ logged }) => (logged ? [line({ msg: "WAF rule violation detected", uri: logged })] : []));
    const said = [message("/?control=page&x=1"), message("/api/x?control=api&x=1")];
    expect(missing([...blocked, ...said], asked)).toEqual([]);
    expect(missing(blocked, asked)).toEqual(["no secret: no message of a rule", "/api/* with no secret: no message of a rule"]);
    expect(missing([...blocked.slice(1), ...said], asked)).toEqual(["/hooks/*: no line of a blocked request at /hooks/wh_teste/redacted"]);
  });

  it("asks for every route whose address has a secret, and that the WAF goes on blocking there", () => {
    const { asked, secrets } = made(), blocks = asked.filter(({ status }) => status === 403).map(({ route }) => route);
    expect(blocks).toEqual(expect.arrayContaining(["/hooks/*", "/p/*", "?code=", "?state=", "?ticket=", "no secret"]));
    expect(new Set(secrets.values()).size).toBe(secrets.size);
  });
});
