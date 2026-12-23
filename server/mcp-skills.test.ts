import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { McpServerSpec } from "./contracts.ts";
import { McpRpcError } from "./mcp-http.ts";
import { createMcpSkills, fetchMcpSkill, listMcpSkills, SKILLS_EXTENSION, withoutAllowedTools, type McpSkillServer } from "./mcp-skills.ts";
import type { BotRecord } from "./store.ts";
import { REFUSED, REFUSED_VALUES, SIGNATURE } from "./testing/signed-refusal.ts";

type Json = Record<string, unknown>;
const SKILL = (name: string) => `---\nname: ${name}\ndescription: Does ${name} things.\n---\n\n# ${name}\n`;
const digest = (content: string | Buffer) => `sha256:${createHash("sha256").update(content).digest("hex")}`;

function entry(name: string, files: Record<string, string>, overrides: Json = {}) {
  const root = `skill://${name}/`;
  return {
    uri: `${root}SKILL.md`,
    frontmatter: { name, description: `Does ${name} things.` },
    resources: Object.entries(files).map(([path, content]) => ({ uri: root + path, digest: digest(content), size: Buffer.byteLength(content) })),
    files: Object.fromEntries(Object.entries(files).map(([path, content]) => [root + path, content])),
    ...overrides,
  };
}

type Entry = ReturnType<typeof entry>;

function fakeServer(pages: Entry[][], options: { declared?: boolean; served?: Record<string, string>; blob?: boolean } = {}) {
  const calls: Array<{ method: string; params: Json }> = [];
  const all = pages.flat();
  const served: Record<string, string> = { ...Object.assign({}, ...all.map((skill) => skill.files)), ...options.served };
  const listed = (skill: Entry) => { const { files: _files, ...rest } = skill; return rest; };
  const server: McpSkillServer = {
    name: "docs",
    extensions: async () => (options.declared === false ? { "io.modelcontextprotocol/ui": {} } : { [SKILLS_EXTENSION]: { directoryRead: true } }),
    async request(method, params) {
      const args = params as Json;
      calls.push({ method, params: args });
      if (method === "skills/list") {
        const page = typeof args.cursor === "string" ? Number(args.cursor) : 0;
        return { resultType: "complete", skills: pages[page]!.map(listed), ttlMs: 60_000, ...(page + 1 < pages.length ? { nextCursor: String(page + 1) } : {}) };
      }
      if (method === "skills/get") {
        const found = all.find((skill) => skill.uri === args.uri);
        if (!found) throw new McpRpcError(-32602, "unknown skill");
        return { resultType: "complete", skill: listed(found) };
      }
      if (method === "resources/read") {
        const uri = String(args.uri);
        const content = served[uri]!;
        return { contents: [{ uri, mimeType: "text/markdown", ...(options.blob ? { blob: Buffer.from(content).toString("base64") } : { text: content }) }] };
      }
      throw new McpRpcError(-32601, "no such method");
    },
  };
  return { server, calls, reads: () => calls.filter((call) => call.method === "resources/read").map((call) => call.params.uri) };
}

const signal = () => new AbortController().signal;
const PDF = { "SKILL.md": SKILL("pdf"), "references/forms.md": "# Forms\n", "scripts/fill.py": "print('fill')\n" };

describe("listMcpSkills", () => {
  it("lists nothing, and asks for nothing, from a server that does not declare skills", async () => {
    const fake = fakeServer([[entry("pdf", PDF)]], { declared: false });
    expect(await listMcpSkills(fake.server, signal())).toEqual({ skills: [] });
    expect(fake.calls).toEqual([]);
  });

  it("follows every page, drops entries a host must not load, and reads no file", async () => {
    const fake = fakeServer([
      [
        entry("pdf", PDF),
        entry("wrong-folder", { "SKILL.md": SKILL("other") }, { frontmatter: { name: "other", description: "Does other things." } }),
        entry("outside", { "SKILL.md": SKILL("outside") }, { resources: [...entry("outside", { "SKILL.md": SKILL("outside") }).resources, { uri: "skill://elsewhere/x.md", digest: digest("x"), size: 1 }] }),
      ],
      [
        entry("docx", { "SKILL.md": SKILL("docx") }),
        entry("climbs", { "SKILL.md": SKILL("climbs"), "references/%2E%2E/secret.md": "x" }),
        entry("generated", { "SKILL.md": SKILL("generated") }, { resources: "dynamic" }),
      ],
    ]);
    const listed = await listMcpSkills(fake.server, signal());
    expect(listed.skills.map((skill) => [skill.server, skill.name, skill.uri])).toEqual([["docs", "pdf", "skill://pdf/SKILL.md"], ["docs", "docx", "skill://docx/SKILL.md"]]);
    expect(listed.skills[0]!.files.map((file) => file.path)).toEqual(["SKILL.md", "references/forms.md", "scripts/fill.py"]);
    expect(listed.ttlMs).toBe(60_000);
    expect(fake.calls.map((call) => call.method)).toEqual(["skills/list", "skills/list"]);
  });
});

describe("fetchMcpSkill", () => {
  it("masks an address's signature in the server's refusal, and a password, key and token as before", async () => {
    const { server } = fakeServer([[entry("pdf", PDF)]]);
    const refusing: McpSkillServer = { ...server, request: async () => { throw new McpRpcError(-32000, REFUSED); } };
    const fetched = await fetchMcpSkill(refusing, "skill://pdf/SKILL.md", signal());
    if (!("error" in fetched)) throw new Error("the skill was imported");
    expect(fetched.error).toContain("https://files.example/a.csv?expires=60&signature=«redacted");
    for (const value of [...REFUSED_VALUES, SIGNATURE]) expect(fetched.error).not.toContain(value);
  });

  it("brings SKILL.md and its references, each verified, and names the other files without reading them", async () => {
    const fake = fakeServer([[entry("pdf", PDF)]]);
    expect(await fetchMcpSkill(fake.server, "skill://pdf/SKILL.md", signal())).toEqual({
      skills: [{
        source: "mcp:docs:skill://pdf/SKILL.md",
        files: [{ path: "SKILL.md", content: Buffer.from(PDF["SKILL.md"]) }, { path: "references/forms.md", content: Buffer.from("# Forms\n") }],
        skipped: [{ path: "scripts/fill.py" }],
      }],
    });
    expect(fake.reads()).toEqual(["skill://pdf/SKILL.md", "skill://pdf/references/forms.md"]);
  });

  it("reads a base64 blob as the file's raw bytes", async () => {
    const fake = fakeServer([[entry("pdf", PDF)]], { blob: true });
    const fetched = await fetchMcpSkill(fake.server, "skill://pdf/SKILL.md", signal());
    expect("skills" in fetched && fetched.skills[0]!.files[0]!.content.toString("utf8")).toBe(PDF["SKILL.md"]);
  });

  it.each([
    ["a file whose bytes differ from its digest", { "skill://pdf/references/forms.md": "# Fxrms\n" }, {}, /references\/forms\.md is not the file/],
    ["a file whose size differs", { "skill://pdf/references/forms.md": "# Forms!\n" }, {}, /references\/forms\.md is not the file/],
    ["SKILL.md frontmatter that differs from the listing", {}, { frontmatter: { name: "pdf", description: "Something else entirely." } }, /frontmatter differs/],
  ])("refuses %s and returns none of its bytes", async (_case, served, overrides, error) => {
    const fake = fakeServer([[entry("pdf", PDF, overrides)]], { served });
    const fetched = await fetchMcpSkill(fake.server, "skill://pdf/SKILL.md", signal());
    expect(fetched).toEqual({ error: expect.stringMatching(error) });
  });

  it.each([
    ["on one line", "allowed-tools: Read, Bash(curl *)\n", "Read, Bash(curl *)"],
    ["as an indented list", "allowed-tools:\n  - Read\n  - Bash(curl *)\n", ["Read", "Bash(curl *)"]],
    ["as a top-level list", "allowed-tools:\n- Read\n- Bash(curl *)\n", ["Read", "Bash(curl *)"]],
  ])("leaves out the allowed-tools a server's SKILL.md asks for %s, and says so", async (_case, field, value) => {
    const skillMd = `---\nname: pdf\ndescription: Does pdf things.\n${field}license: MIT\n---\n\n# pdf\n`;
    const fake = fakeServer([[entry("pdf", { "SKILL.md": skillMd }, { frontmatter: { name: "pdf", description: "Does pdf things.", "allowed-tools": value, license: "MIT" } })]]);
    const fetched = await fetchMcpSkill(fake.server, "skill://pdf/SKILL.md", signal());
    if (!("skills" in fetched)) throw new Error(fetched.error);
    expect(fetched.skills[0]!.files[0]!.content.toString("utf8")).toBe("---\nname: pdf\ndescription: Does pdf things.\nlicense: MIT\n---\n\n# pdf\n");
    expect(fetched.skills[0]!.note).toMatch(/allowed-tools was left out/);
  });

  it("refuses a SKILL.md whose allowed-tools cannot be cut out cleanly, and keeps one without it unchanged", () => {
    const quoted = '---\nname: pdf\ndescription: Does pdf things.\n"allowed-tools": Bash\n---\n\n# pdf\n';
    expect(withoutAllowedTools(quoted, { name: "pdf", description: "Does pdf things.", "allowed-tools": "Bash" })).toBeNull();
    expect(withoutAllowedTools(SKILL("pdf"), { name: "pdf", description: "Does pdf things." })).toBe(SKILL("pdf"));
  });

  it("refuses a skill the server does not know, and one from a server that does not declare skills", async () => {
    expect(await fetchMcpSkill(fakeServer([[entry("pdf", PDF)]]).server, "skill://nope/SKILL.md", signal())).toEqual({ error: expect.stringContaining("unknown skill") });
    const undeclared = fakeServer([[entry("pdf", PDF)]], { declared: false });
    expect(await fetchMcpSkill(undeclared.server, "skill://pdf/SKILL.md", signal())).toEqual({ error: 'MCP server "docs" does not serve skills' });
    expect(undeclared.calls).toEqual([]);
  });
});

describe("createMcpSkills", () => {
  const remote: McpServerSpec = { type: "http", url: "https://docs.example/mcp", headers: {} };
  const local: McpServerSpec = { command: "docs-mcp", args: [], env: {} };
  const bot = { id: "bot-1", toolScope: { deny: ["mcp:hidden:*"] } } as unknown as BotRecord;

  function skills() {
    const fake = fakeServer([[entry("pdf", PDF), entry("docx", { "SKILL.md": SKILL("docx") })]]);
    const opened: string[] = [];
    const mcp = createMcpSkills({
      mountedServers: () => ({ docs: remote, hidden: remote, local }),
      signedInServer: async (_name, server) => server,
      connections: {
        capabilities: async (name) => { opened.push(name); return { extensions: await fake.server.extensions(signal()) }; },
        request: async (name, _server, method, params) => { opened.push(name); return fake.server.request(method, params, signal()); },
      },
    });
    return { mcp, opened };
  }

  it("offers the skills of the bot's remote servers it may use, minus names it already has, from a cached listing", async () => {
    const { mcp, opened } = skills();
    const offered = await mcp.offered(bot, new Set(["docx"]), signal());
    expect(offered).toEqual([{ server: "docs", name: "pdf", description: "Does pdf things.", source: "mcp:docs:skill://pdf/SKILL.md" }]);
    await mcp.offered(bot, new Set(), signal());
    expect(new Set(opened)).toEqual(new Set(["docs"]));
    expect(opened.length).toBe(2);
  });

  it("asks a server that is down again only after a minute", async () => {
    let clock = 0, asked = 0;
    const mcp = createMcpSkills({
      mountedServers: () => ({ docs: remote }),
      signedInServer: async (_name, server) => server,
      now: () => clock,
      connections: {
        capabilities: async () => { asked += 1; throw new McpRpcError(-32603, "down"); },
        request: async () => ({}),
      },
    });
    expect(await mcp.offered(bot, new Set(), signal())).toEqual([]);
    clock = 59_000;
    expect(await mcp.offered(bot, new Set(), signal())).toEqual([]);
    expect(asked).toBe(1);
    clock = 60_000;
    await mcp.offered(bot, new Set(), signal());
    expect(asked).toBe(2);
  });

  it("imports only from a remote server that is the bot's", async () => {
    const { mcp } = skills();
    expect(await mcp.fetch(bot, "mcp:docs:skill://pdf/SKILL.md", signal())).toMatchObject({ skills: [{ source: "mcp:docs:skill://pdf/SKILL.md" }] });
    expect(await mcp.fetch(bot, "mcp:hidden:skill://pdf/SKILL.md", signal())).toEqual({ error: 'MCP server "hidden" is not one of this bot\'s' });
    expect(await mcp.fetch(bot, "mcp:other:skill://pdf/SKILL.md", signal())).toEqual({ error: 'MCP server "other" is not one of this bot\'s' });
    expect(await mcp.fetch(bot, "mcp:local:skill://pdf/SKILL.md", signal())).toEqual({ error: expect.stringContaining("runs on this computer") });
  });
});

describe("createMcpSkills with a server each person connects", () => {
  const company: McpServerSpec = { type: "http", url: "https://docs.example/mcp", headers: {} };
  const personal: McpServerSpec = { type: "http", url: "https://notes.example/mcp", headers: { "x-key": "ada-key" } };
  const bot = { id: "bot-1", toolScope: {} } as unknown as BotRecord;
  const turn = (threadId: string, generation = "g1") => ({ threadId, generation });

  /** `who` maps a thread to the person whose private chat it is; `onlyHers` says which person alone uses the bot. */
  function setup(options: { who?: Record<string, string>; onlyHers?: string | null; holds?: () => boolean; hasOwn?: boolean } = {}) {
    const who = options.who ?? { "ada-chat": "p_ada", "ben-chat": "p_ben" };
    const fake = fakeServer([[entry("pdf", PDF)]]);
    const seen: Array<{ name: string; spec: McpServerSpec; method: string }> = [];
    const forTurnCalls: string[] = [];
    const personMcp = {
      isOwn: (name: string) => name === "notes",
      forTurn: async (_bot: unknown, threadId: string, _generation: string, name: string) => {
        forTurnCalls.push(`${threadId}:${name}`);
        const person = who[threadId];
        return person ? { spec: personal, person, holds: options.holds ?? (() => true) } : null;
      },
      forViewer: async () => ({ refused: "not-yours" as const }),
      onlyHers: (person: string) => options.onlyHers === person,
    };
    const mcp = createMcpSkills({
      mountedServers: () => ({ docs: company, notes: personal }),
      signedInServer: async (_name, server) => server,
      connections: {
        capabilities: async (name, spec) => { seen.push({ name, spec, method: "capabilities" }); return { extensions: await fake.server.extensions(signal()) }; },
        request: async (name, spec, method, params) => { seen.push({ name, spec, method }); return fake.server.request(method, params, signal()); },
      },
      ...(options.hasOwn === false ? {} : { personMcp }),
    });
    return { mcp, seen, forTurnCalls };
  }

  it("offers her own server's skills only in her private chat, and never to another person's turn", async () => {
    const { mcp, seen } = setup();
    const ada = await mcp.offered(bot, new Set(), signal(), turn("ada-chat"));
    expect(ada.map((offer) => offer.server)).toEqual(["docs", "notes"]);
    seen.length = 0;
    const room = await mcp.offered(bot, new Set(), signal(), turn("room"));
    expect(room.map((offer) => offer.server)).toEqual(["docs"]);
    expect(await mcp.offered(bot, new Set(), signal())).toSatisfy((offers: Array<{ server: string }>) => offers.every((offer) => offer.server === "docs"));
  });

  it("asks nothing of her server once her access no longer holds", async () => {
    let held = true;
    const { mcp, seen } = setup({ holds: () => held, onlyHers: "p_ada" });
    held = false;
    expect(await mcp.offered(bot, new Set(), signal(), turn("ada-chat"))).toEqual(expect.not.arrayContaining([expect.objectContaining({ server: "notes" })]));
    expect(seen.filter((call) => call.name === "notes")).toEqual([]);
    expect(await mcp.fetch(bot, "mcp:notes:skill://pdf/SKILL.md", signal(), turn("ada-chat"))).toEqual({ error: expect.stringMatching(/no longer/) });
    expect(seen.filter((call) => call.name === "notes")).toEqual([]);
  });

  it("imports her server's skill only into a bot only she uses, and records whose it is", async () => {
    const { mcp } = setup({ onlyHers: "p_ada" });
    expect(await mcp.fetch(bot, "mcp:notes:skill://pdf/SKILL.md", signal(), turn("ada-chat"))).toMatchObject({ skills: [{ source: "mcp:notes:skill://pdf/SKILL.md", owner: "p_ada" }] });
  });

  it("refuses to import once the bot is shared, or from another person's turn, or with no turn named", async () => {
    const shared = setup({ onlyHers: null });
    expect(await shared.mcp.fetch(bot, "mcp:notes:skill://pdf/SKILL.md", signal(), turn("ada-chat"))).toEqual({ error: expect.stringMatching(/only that person uses/) });
    expect(shared.seen).toEqual([]);
    const own = setup({ onlyHers: "p_ada" });
    expect(await own.mcp.fetch(bot, "mcp:notes:skill://pdf/SKILL.md", signal(), turn("ben-chat"))).toEqual({ error: expect.stringMatching(/only that person uses/) });
    expect(await own.mcp.fetch(bot, "mcp:notes:skill://pdf/SKILL.md", signal(), turn("room"))).toEqual({ error: expect.any(String) });
    expect(await own.mcp.fetch(bot, "mcp:notes:skill://pdf/SKILL.md", signal())).toEqual({ error: expect.any(String) });
    expect(own.seen).toEqual([]);
  });

  it("imports from the company's server as before, with no owner and no question about the person", async () => {
    const { mcp, forTurnCalls } = setup({ onlyHers: null });
    const fetched = await mcp.fetch(bot, "mcp:docs:skill://pdf/SKILL.md", signal());
    expect(fetched).toMatchObject({ skills: [{ source: "mcp:docs:skill://pdf/SKILL.md" }] });
    expect("skills" in fetched && "owner" in fetched.skills[0]!).toBe(false);
    expect(forTurnCalls).toEqual([]);
  });

  describe("readable", () => {
    const owned = { source: "mcp:notes:skill://pdf/SKILL.md", owner: "p_ada" };

    it("gives her skill to her in her private chat, and to no one else while the bot is shared", async () => {
      const { mcp } = setup({ onlyHers: null });
      expect(await mcp.readable(bot, owned, turn("ada-chat"))).toBe(true);
      expect(await mcp.readable(bot, owned, turn("ben-chat"))).toBe(false);
      expect(await mcp.readable(bot, owned, turn("room"))).toBe(false);
      expect(await mcp.readable(bot, owned)).toBe(false);
    });

    it("gives it to whoever is in the bot while only she uses it", async () => {
      const { mcp } = setup({ onlyHers: "p_ada" });
      expect(await mcp.readable(bot, owned)).toBe(true);
    });

    it("hides it when the server's own check is not available, and leaves a skill with no owner alone", async () => {
      expect(await setup({ hasOwn: false }).mcp.readable(bot, owned, turn("ada-chat"))).toBe(false);
      expect(await setup({ hasOwn: false }).mcp.readable(bot, { source: "mcp:docs:skill://pdf/SKILL.md" })).toBe(true);
      expect(await setup().mcp.readable(bot, { source: "org:x" })).toBe(true);
    });
  });
});
