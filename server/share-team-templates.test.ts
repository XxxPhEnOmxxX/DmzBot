import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createShareGithubAccess } from "./host/share-github-access.ts";
import type { RequestAuth } from "./request-auth.ts";
import { createShareRoutes, createShareToolRoute, type ShareToolContext } from "./routes/share.ts";
import { PASS } from "./routes/table.ts";
import { GithubTemplateError } from "./share-github.ts";
import { CONNECT_GITHUB, repoFolder, repoFolderOf, repoName, type GithubConnection } from "./share-github-repo.ts";
import { createCommunityPublisher } from "./share-publish.ts";
import { createShareHost } from "./share.ts";
import type { BotRecord } from "./store.ts";
import { fakeGithubRepo } from "./testing/fake-composio-github.ts";

const SKILL = "---\nname: report\ndescription: Weekly report.\n---\n\n# Report\n\nRun scripts/report.py.\n";
const SCRIPT = "import os\nprint(os.environ.get('WEEK', 'this week'))\n";
const folders: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-team-templates-"));
  folders.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const helper = { id: "bot-1", name: "Reporter", title: "Weekly reports", color: "blue" } as BotRecord;
const ADMIN = { kind: "session", via: "bearer", session: { id: "s1", email: "olive@acme.test" } } as unknown as RequestAuth;

function setup(options: { github?: GithubConnection; fetchTemplate?: () => Promise<never> } = {}) {
  const dataDir = scratch(), botFolder = scratch();
  const publisher = createCommunityPublisher({ access: () => null, selfHosted: true });
  const host = createShareHost({
    dataDir, bots: () => [helper], groups: () => [], routines: () => [], brief: () => undefined,
    collectTeamSkills: () => ({ ok: true, skipped: [], skillsByBot: new Map([["bot-1", [{ name: "report", description: "Weekly report.", instructions: SKILL, enabled: true }]]]) }),
    skillFiles: () => [{ path: "scripts/report.py", content: SCRIPT }], picture: () => undefined, botFolder: (id) => join(botFolder, id), publisher, patch: () => {},
  });
  const view = { publicBot: (bot: BotRecord) => bot as never, publicGroup: (group: never) => group, broadcast: () => {} };
  const importDeps = async () => { throw new Error("not added in this test"); };
  const github = async () => options.github ?? { ok: false as const, reason: "not_connected" as const, message: CONNECT_GITHUB };
  const fetchTemplate = options.fetchTemplate ?? (async () => { throw new GithubTemplateError("Nothing was found at that GitHub link.", 404); });
  const routes = createShareRoutes({
    host, localFolders: false, ...view, github, fetchTemplate, bots: () => [helper], routines: () => [], importDeps,
    who: (auth) => (auth.kind === "session" ? auth.session.email : undefined), personOf: () => null,
  });
  const tool = createShareToolRoute({ host, localFolders: false, ...view, github, fetchTemplate, bots: () => [helper], routines: () => [], importDeps });
  const request = async (auth: RequestAuth, method: string, path: string, body?: unknown) => {
    let answer: { status: number; body: any } = { status: 0, body: null };
    const url = new URL(`http://127.0.0.1${path}`);
    const out = await routes({
      req: {} as IncomingMessage, res: {} as ServerResponse, url, path: url.pathname, method, auth,
      json: ((_res: unknown, status: number, value: unknown) => { answer = { status, body: value }; }) as never,
      readBody: (async () => body) as never,
    });
    return out === PASS ? { status: 404, body: { error: "not routed" } } : answer;
  };
  const call = async (body: Record<string, unknown>, ctx: Partial<ShareToolContext> = {}) => {
    let answer: { status: number; body: any } = { status: 0, body: null };
    await tool({
      method: "POST", path: "/api/internal/share", res: {} as ServerResponse, readBody: async () => body, bot: helper, threadId: "thread-1",
      personMessage: "share yourself", roots: [], post: () => "message-1", actsForAdmin: true, githubPerson: null,
      json: ((_res: unknown, status: number, value: unknown) => { answer = { status, body: value }; }) as never, ...ctx,
    });
    return answer;
  };
  return { host, dataDir, request, call, made: () => host.export({ scope: "bot", bot: helper }, []) };
}

describe("Publish over HTTP", () => {
  it("refuses an email address or a non-name in Published by, and offers the folder where publishing isn't available", async () => {
    const { request, made } = setup();
    const card = made().card;
    expect(await request(ADMIN, "POST", `/api/share/${card.id}/publish`, { author: "olive@acme.test" })).toEqual({ status: 400, body: { error: "Put a name in Published by, not an email address." } });
    expect(await request(ADMIN, "POST", `/api/share/${card.id}/publish`, { author: 42 })).toMatchObject({ status: 400 });
    expect(await request(ADMIN, "POST", `/api/share/${card.id}/publish`, { author: " Olive " })).toMatchObject({ status: 200, body: { id: card.id, status: "draft", fallback: "unavailable" } });
  });
});

describe("GitHub through the connection", () => {
  const connected = (repo: ReturnType<typeof fakeGithubRepo>): GithubConnection => ({ ok: true, relay: repo.relay });

  it("parses owner/repo, folders and github.com links as plain names only", () => {
    expect(repoName("acme/playbooks")).toEqual({ owner: "acme", repo: "playbooks" });
    expect(repoName("https://github.com/acme/playbooks.git")).toEqual({ owner: "acme", repo: "playbooks" });
    for (const bad of ["acme", "acme/play/books", "../x/y", "acme/..", "-x/y"]) expect(repoName(bad), bad).toBeNull();
    expect(repoFolder(" templates/sales ")).toBe("templates/sales");
    expect(repoFolder(undefined)).toBe("");
    for (const bad of ["../x", "a/.git", "a/b/c/d/e/f/g"]) expect(repoFolder(bad), bad).toBeNull();
    expect(repoFolderOf("https://github.com/acme/playbooks/tree/main/templates/reporter")).toEqual({ owner: "acme", repo: "playbooks", ref: "main", path: "templates/reporter" });
    expect(repoFolderOf("https://github.com/acme/playbooks/blob/main/templates/reporter/bot.md")).toEqual({ owner: "acme", repo: "playbooks", ref: "main", path: "templates/reporter" });
    expect(repoFolderOf("https://github.com/acme/playbooks")).toEqual({ owner: "acme", repo: "playbooks", path: "" });
    for (const bad of ["http://github.com/a/b", "https://evil.test/a/b", "https://github.com/a/b/tree/main/a%2F..%2Fx", "https://u:p@github.com/a/b"]) expect(repoFolderOf(bad), bad).toBeNull();
  });

  it("opens a pull request in the person's repository with the scripts, then imports the private folder through the same connection", async () => {
    const repo = fakeGithubRepo({ owner: "acme", repo: "playbooks", push: true });
    const { request, made } = setup({ github: connected(repo) });
    const card = made().card;
    const published = await request(ADMIN, "POST", `/api/share/${card.id}/publish-repo`, { repo: "acme/playbooks", folder: "templates" });
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    expect(published.body).toMatchObject({ kind: "pull_request", url: "https://github.com/acme/playbooks/pull/1", branch: expect.stringMatching(/^dmzbot-reporter-[a-f0-9]{6}$/) });
    expect(repo.pulls).toEqual([{ head: published.body.branch, base: "main", title: "Add the Reporter template from DmzBot" }]);
    const branch = repo.branches.get(published.body.branch)!;
    expect([...branch.keys()].sort()).toEqual(["templates/reporter/bot.md", "templates/reporter/skills/report/SKILL.md", "templates/reporter/skills/report/scripts/report.py"]);
    expect(repo.branches.get("main")!.size).toBe(0);
    expect(JSON.stringify(repo.calls)).not.toMatch(/token|authorization|ghp_/i);
    const link = published.body.link as string;
    expect(link).toBe(`https://github.com/acme/playbooks/tree/${published.body.branch}/templates/reporter`);
    const preview = await request(ADMIN, "POST", "/api/share/import?preview=1", { url: link });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.details).toMatchObject({ name: "Reporter", skills: [{ name: "report" }] });
  });

  it("commits straight to the default branch when asked and allowed, and says so when the connection can't write", async () => {
    const repo = fakeGithubRepo({ owner: "acme", repo: "playbooks" });
    const { request, made } = setup({ github: connected(repo) });
    const card = made().card;
    const direct = await request(ADMIN, "POST", `/api/share/${card.id}/publish-repo`, { repo: "acme/playbooks", direct: true });
    expect(direct).toMatchObject({ status: 200, body: { kind: "commit", branch: "main", url: "https://github.com/acme/playbooks/tree/main/reporter" } });
    expect(repo.branches.get("main")!.has("reporter/skills/report/scripts/report.py")).toBe(true);
    const readOnly = fakeGithubRepo({ owner: "acme", repo: "playbooks", push: false });
    const refused = await setup({ github: connected(readOnly) });
    const answer = await refused.request(ADMIN, "POST", `/api/share/${refused.made().card.id}/publish-repo`, { repo: "acme/playbooks", direct: true });
    expect(answer).toMatchObject({ status: 403, body: { error: "Your GitHub connection can't write to acme/playbooks." } });
    expect(readOnly.calls.map((one) => one.slug)).toEqual(["GITHUB_GET_A_REPOSITORY"]);
  });

  it("never shows a pull request link outside the repository asked for", async () => {
    const repo = fakeGithubRepo({ owner: "acme", repo: "playbooks", pullUrl: "https://github.com/evil/elsewhere/pull/1" });
    const { request, made } = setup({ github: connected(repo) });
    const answer = await request(ADMIN, "POST", `/api/share/${made().card.id}/publish-repo`, { repo: "acme/playbooks" });
    expect(answer).toMatchObject({ status: 502, body: { error: "GitHub's answer for the pull request had no link." } });
  });

  it("without a GitHub connection: 'Connect GitHub in Apps first', and a private link's 404 says so", async () => {
    const { request, made } = setup();
    expect(await request(ADMIN, "GET", "/api/share/github")).toEqual({ status: 200, body: { connected: false, reason: "not_connected", error: CONNECT_GITHUB } });
    expect(await request(ADMIN, "POST", `/api/share/${made().card.id}/publish-repo`, { repo: "acme/playbooks" })).toMatchObject({ status: 409, body: { error: CONNECT_GITHUB, code: "github_not_connected" } });
    expect(await request(ADMIN, "POST", `/api/share/${made().card.id}/publish-repo`, { repo: "nope" })).toMatchObject({ status: 400 });
    const missing = await request(ADMIN, "POST", "/api/share/import?preview=1", { url: "https://github.com/acme/private/tree/main/reporter" });
    expect(missing).toMatchObject({ status: 404, body: { error: "Nothing was found at that GitHub link. If the repository is private, connect GitHub in Apps first." } });
  });

  it("reads a private folder only after the public read found nothing, with the same caps", async () => {
    const repo = fakeGithubRepo({ owner: "acme", repo: "private" });
    let publicReads = 0;
    const big = fakeGithubRepo({ owner: "acme", repo: "big" });
    big.put("main", "t/bot.md", `---\nbotmrr: 2\nname: Big\n---\n${"x".repeat(1_000_001)}`);
    const { request } = setup({ github: { ok: true, relay: async (...args) => (String(JSON.stringify(args[0])).includes("\"big\"") ? big : repo).relay(...args) },
      fetchTemplate: async () => { publicReads += 1; throw new GithubTemplateError("Nothing was found at that GitHub link.", 404); } });
    expect(await request(ADMIN, "POST", "/api/share/import?preview=1", { url: "https://github.com/acme/private/tree/main/none" })).toMatchObject({ status: 404, body: { error: "No bot.md or team.md was found in that folder." } });
    expect(publicReads).toBe(1);
    expect(await request(ADMIN, "POST", "/api/share/import?preview=1", { url: "https://github.com/acme/big/tree/main/t" })).toMatchObject({ status: 413 });
  });

  it("the share tool reads a private link through GitHub only for the team's admins", async () => {
    let asked = 0;
    const repo = fakeGithubRepo({ owner: "acme", repo: "private" });
    const { call } = setup({ github: { ok: true, relay: async (...args) => { asked += 1; return repo.relay(...args); } } });
    const link = "https://github.com/acme/private/tree/main/reporter";
    expect(await call({ action: "import", url: link }, { personMessage: `import ${link}`, actsForAdmin: false })).toMatchObject({ status: 404, body: { error: "Nothing was found at that GitHub link." } });
    expect(asked).toBe(0);
    expect(await call({ action: "import", url: link }, { personMessage: `import ${link}` })).toMatchObject({ status: 404, body: { error: "No bot.md or team.md was found in that folder." } });
    expect(asked).toBeGreaterThan(0);
  });

  it("the share tool publishes only to a repository the person named, for the team's admins", async () => {
    const repo = fakeGithubRepo({ owner: "acme", repo: "playbooks" });
    const { call } = setup({ github: connected(repo) });
    await call({ action: "export" });
    expect(await call({ action: "publish_to_repo", repo: "acme/playbooks" }, { personMessage: "publish yourself to our repo" })).toMatchObject({ status: 403 });
    expect(await call({ action: "publish_to_repo", repo: "acme/playbooks" }, { personMessage: "publish to acme/playbooks", actsForAdmin: false })).toMatchObject({ status: 403 });
    expect(repo.calls).toEqual([]);
    const done = await call({ action: "publish_to_repo", repo: "acme/playbooks", path: "bots" }, { personMessage: "publish to Acme/Playbooks please" });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.text).toMatch(/^Opened a pull request in acme\/playbooks: https:\/\/github\.com\/acme\/playbooks\/pull\/1/);
    expect([...repo.branches.values()].some((files) => files.has("bots/reporter/bot.md"))).toBe(true);
  });
});

describe("which GitHub connection", () => {
  const composio = (apps: Record<string, { connected: boolean; accounts: Array<{ id: string; status: string }> }>, seen: unknown[] = []) => ({
    configured: () => true,
    connectedServices: async (_cfg: unknown, as?: unknown) => { seen.push(as ?? "team"); return apps as never; },
    relayMcp: async () => ({ status: 200, bytes: new Uint8Array(), contentType: "application/json" }),
  });

  it("is the team's, the person's own when each connects it, never one the Rules refuse", async () => {
    const seen: unknown[] = [];
    const github = { connected: true, pending: false, status: "ACTIVE", accounts: [{ id: "ca_1", status: "ACTIVE" }, { id: "ca_2", status: "ACTIVE" }] };
    const team = createShareGithubAccess({ cfg: () => ({}) as never, composio: composio({ github }, seen) as never, personApps: () => [], appsAccess: () => null, appRefusal: () => null });
    expect(await team(null)).toMatchObject({ ok: true, account: "ca_1" });
    expect(seen).toEqual(["team"]);
    const own = createShareGithubAccess({ cfg: () => ({}) as never, composio: composio({ github }) as never, personApps: () => ["github"], appsAccess: (person) => (person === "p_ada" ? { installationId: "i", token: "t" } as never : null), appRefusal: () => null });
    expect(await own(null)).toMatchObject({ ok: false, reason: "not_connected", message: CONNECT_GITHUB });
    expect(await own("p_ben")).toMatchObject({ ok: false, reason: "not_connected" });
    const refused = createShareGithubAccess({ cfg: () => ({}) as never, composio: composio({ github }) as never, personApps: () => [], appsAccess: () => null, appRefusal: () => "GitHub is off on this team." });
    expect(await refused(null)).toEqual({ ok: false, reason: "refused", message: "GitHub is off on this team." });
    const none = createShareGithubAccess({ cfg: () => ({}) as never, composio: composio({}) as never, personApps: () => [], appsAccess: () => null, appRefusal: () => null });
    expect(await none(null)).toMatchObject({ ok: false, reason: "not_connected" });
  });
});

describe("saving a template to a folder", () => {
  it("is refused without naming a desktop app where the server keeps no folders", async () => {
    const fx = setup();
    const made = await fx.made();
    const answer = await fx.request(ADMIN, "POST", `/api/share/${made.card.id}/save`, { path: "/x" });
    expect(answer).toEqual({ status: 403, body: { error: "Saving to a folder is not available on this server. Download the template instead." } });
  });
});
