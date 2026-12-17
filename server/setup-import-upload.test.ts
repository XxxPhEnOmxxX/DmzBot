// The import of a person's AI apps from an uploaded .zip (2026-12-17-17). The archive is untrusted: what it may hold,
// what is refused whole, and that no secret in it is ever offered.
import { describe, expect, it } from "vitest";

import { openUpload, UploadRefused, type UploadRefusal } from "./setup-import-upload.ts";
import { buildZip, type ZipFixtureMember } from "./testing/zip-fixture.ts";

const skill = (name: string, body = "Do the thing.") => `---\nname: ${name}\ndescription: ${name} skill\n---\n${body}\n`;
const KEY = `sk-ant-api03-${"a".repeat(40)}`;
const open = (members: ZipFixtureMember[]) => openUpload(buildZip(members), {});
const refusal = (members: ZipFixtureMember[]): UploadRefusal | "read" => {
  try {
    open(members).close();
    return "read";
  } catch (error) {
    if (error instanceof UploadRefused) return error.reason;
    throw error;
  }
};

describe("an uploaded archive", () => {
  it("is refused whole for a path that escapes, a link, a repeated name and more than it may hold", () => {
    const fine = { name: ".claude/skills/tidy/SKILL.md", data: skill("tidy") };
    expect(refusal([fine])).toBe("read");
    expect(refusal([fine, { name: "../outside.md", data: "x" }])).toBe("unsafe");
    expect(refusal([fine, { name: "/etc/passwd", data: "x" }])).toBe("unsafe");
    expect(refusal([fine, { name: ".claude/skills/tidy/link", data: "/etc", mode: 0o120777 }])).toBe("unsafe");
    expect(refusal([fine, { name: ".CLAUDE/skills/tidy/skill.md", data: "x" }])).toBe("unsafe");
    expect(refusal([fine, { name: "secret.txt", data: "x", flags: 1 }])).toBe("unsafe");
    expect(refusal([fine, { name: "big.bin", data: "x", declaredBytes: 80 * 1024 * 1024 }])).toBe("large");
    expect(refusal(Array.from({ length: 5_001 }, (_, at) => ({ name: `n/${at}`, data: "" })))).toBe("large");
    expect(() => openUpload(Buffer.from("not a zip"), {})).toThrow(UploadRefused);
  });

  it("finds skills and servers by the tools' own paths, zipped from the home folder, a tool's folder or a wrapper", () => {
    for (const prefix of [".claude/", "", "export/.claude/"]) {
      const upload = open([{ name: `${prefix}skills/tidy/SKILL.md`, data: skill("tidy") }]);
      expect(upload.skills().inputs.map((one) => [one.name, one.entry.source]), prefix).toEqual([["tidy", "claudeCode"]]);
      upload.close();
    }
    const codex = open([{ name: "config.toml", data: '[mcp_servers.docs]\ncommand = "npx"\n' }, { name: "skills/notes/SKILL.md", data: skill("notes") }]);
    expect(codex.skills().inputs.map((one) => [one.name, one.entry.source])).toEqual([["notes", "codex"]]);
    expect(codex.tools({}).map((tool) => tool.name)).toEqual(["docs"]);
    codex.close();
  });

  it("never offers a credential: not a skill that holds one, not a secret file, not a value of a server", () => {
    const upload = open([
      { name: ".claude/skills/leaky/SKILL.md", data: skill("leaky", `Use ${KEY}.`) },
      { name: ".claude/skills/tidy/SKILL.md", data: skill("tidy") },
      { name: ".claude/skills/tidy/notes.md", data: "Plain notes." },
      { name: ".claude/skills/tidy/.credentials.json", data: `{"key":"${KEY}"}` },
      { name: ".claude/skills/tidy/credentials.json", data: `{"key":"${KEY}"}` },
      { name: ".claude/skills/tidy/run.sh", data: `export KEY=${KEY}` },
      { name: ".claude/history.jsonl", data: KEY },
      { name: ".claude.json", data: JSON.stringify({ mcpServers: {
        mail: { command: "npx", args: ["mail"], env: { MAIL_TOKEN: KEY } },
        web: { type: "http", url: "https://web.example.test/mcp", headers: { Authorization: `Bearer ${KEY}` } },
        flagged: { command: "npx", args: ["tool", "--api-key", "abcdefgh12345678"] },
        query: { type: "http", url: "https://q.example.test/mcp?token=abcdefgh12345678" },
      } }) },
    ]);
    const skills = upload.skills();
    expect(skills.inputs.map((one) => one.name)).toEqual(["tidy"]);
    expect(skills.inputs[0]!.files.map((file) => file.path)).toEqual(["notes.md"]);
    expect(skills.secret).toEqual(["leaky"]);
    const tools = upload.tools({});
    expect(tools.map((tool) => [tool.name, tool.status, tool.values])).toEqual([
      ["mail", "new", ["MAIL_TOKEN"]],
      ["web", "new", ["Authorization"]],
      ["flagged", "secret", []],
      ["query", "secret", []],
    ]);
    expect(JSON.stringify([skills, tools])).not.toContain(KEY);
    expect(JSON.stringify(tools)).not.toContain("abcdefgh12345678");
    upload.close();
  });
});
