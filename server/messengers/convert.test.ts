import { describe, expect, it } from "vitest";

import type { MessengerAbilities } from "./driver.ts";
import { convert, type ConvertTo, type OutFile, type Piece } from "./convert.ts";
import { PROFILES } from "./testing/profiles.ts";

const WEB = "https://dmz.example/c/1";
const can = (more: Partial<MessengerAbilities> = {}): MessengerAbilities => ({ ...PROFILES.replies, ...more });
const small = (max: number, style: MessengerAbilities["text"]["style"] = "markdown") => can({ text: { max, style } });
const to = (more: Partial<ConvertTo> = {}): ConvertTo => ({ link: WEB, media: true, say: (what, params) => [what, ...Object.values(params ?? {})].join(" "), ...more });
const texts = (pieces: Piece[]) => pieces.map(({ text }) => text);
const made = (piece: Piece | undefined) => piece?.file && "content" in piece.file ? piece.file : undefined;
const table = (rows: number, columns = 4) => [
  `| ${Array.from({ length: columns }, (_, c) => `H${c + 1}`).join(" | ")} |`, `|${" --- |".repeat(columns)}`,
  ...Array.from({ length: rows }, (_, r) => `| ${Array.from({ length: columns }, (_, c) => `r${r + 1}c${c + 1}`).join(" | ")} |`),
].join("\n");
const file = (more: Partial<OutFile> = {}): OutFile => ({ ref: "f1", kind: "document", name: "plan.pdf", mime: "application/pdf", bytes: 10, ...more });

describe("a table", () => {
  it("of eight rows and four columns becomes a list", () => {
    const pieces = convert({ text: `Before\n\n${table(8)}\n\nAfter` }, can(), to());
    expect(pieces).toHaveLength(1);
    expect(pieces[0]!.text!.split("\n")).toEqual(["Before", "", ...Array.from({ length: 8 }, (_, r) => `- **r${r + 1}c1** — H2: r${r + 1}c2; H3: r${r + 1}c3; H4: r${r + 1}c4`), "", "After"]);
  });

  it("of one more row or column goes as a file, and its place says so", () => {
    for (const big of [table(9), table(2, 5)]) {
      const pieces = convert({ text: `Before\n\n${big}\n\nAfter` }, can(), to());
      expect(texts(pieces)).toEqual(["Before\n\ntableInFile\n\nAfter", undefined]);
      expect(made(pieces[1])).toMatchObject({ name: "tableName-1.csv", mime: "text/csv", kind: "document" });
    }
    expect(made(convert({ text: table(9, 2) }, can(), to())[1])!.content.split("\r\n").slice(0, 2)).toEqual(["\uFEFFH1,H2", "r1c1,r1c2"]);
  });

  it("goes by the web where no file does, and as a list to who has no web", () => {
    for (const [abilities, media] of [[can(), false], [can({ media: { ...PROFILES.replies.media, out: { image: 0, document: 0, audio: 0, voice: 0 } } }), true]] as const) {
      expect(texts(convert({ text: table(9) }, abilities, to({ media })))).toEqual([`tableOnWeb ${WEB}`]);
      expect(texts(convert({ text: table(9) }, abilities, to({ media, link: null })))[0]).toContain("- **r9c1** — H2: r9c2");
    }
  });

  it("keeps a cell with a bar, a comma or a quote whole, and none starts a formula", () => {
    const text = `| A | B |\n|---|---|\n| a\\|b | x, "y" |\n| =HYPERLINK("x") | -12,5 |\n| @cmd | +55 11 9 |\n${"| 1 | 2 |\n".repeat(6)}`;
    const content = made(convert({ text }, can(), to())[1])!.content.split("\r\n");
    expect(content.slice(1, 4)).toEqual(['a|b,"x, ""y"""', `"'=HYPERLINK(""x"")","-12,5"`, "'@cmd,+55 11 9"]);
  });

  it("inside a block of code is code", () => {
    const text = `\`\`\`\n${table(9)}\n\`\`\``;
    expect(texts(convert({ text }, can(), to()))).toEqual([text]);
  });
});

describe("a long text", () => {
  const long = (parts: number) => Array.from({ length: parts }, (_, n) => `${n}`.repeat(90)).join("\n\n");

  it("goes in three messages, and past that as a file", () => {
    expect(texts(convert({ text: long(3) }, small(100), to()))).toEqual(["0", "1", "2"].map((n) => n.repeat(90)));
    const pieces = convert({ text: long(4) }, small(100), to());
    expect(texts(pieces)).toEqual(["textInFile", undefined]);
    expect(made(pieces[1])).toEqual({ kind: "document", name: "textName.md", mime: "text/markdown", content: long(4) });
  });

  it("goes by the web without files, and whole in parts to who has no web", () => {
    expect(texts(convert({ text: long(4) }, small(100), to({ media: false })))).toEqual([`textOnWeb ${WEB}`]);
    expect(convert({ text: long(6) }, small(100), to({ media: false, link: null }))).toHaveLength(6);
  });

  it("is never cut inside a link, a character or a word", () => {
    const link = "[the plan](https://example.com/a/very/long/path)";
    expect(texts(convert({ text: `${"word ".repeat(9)}${link} end` }, small(60), to()))).toEqual(["word ".repeat(9).trim(), `${link} end`]);
    const bare = `${"word ".repeat(9)}https://example.com/a?b=c.d end`;
    expect(texts(convert({ text: bare }, small(60), to()))[1]).toBe("https://example.com/a?b=c.d end");
    const faces = texts(convert({ text: "😀".repeat(20) }, small(15), to({ media: false, link: null })));
    expect(faces.join("")).toBe("😀".repeat(20));
    for (const part of faces) expect(part).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
  });

  it("is cut before a block of code that fits, and a larger one is closed and opened again", () => {
    const block = `\`\`\`ts\n${"a = 1;\n".repeat(5)}\`\`\``;
    expect(texts(convert({ text: `${"x".repeat(40)}\n${block}` }, small(60), to()))).toEqual(["x".repeat(40), block]);
    const parts = texts(convert({ text: `\`\`\`ts\n${"a = 1;\n".repeat(12)}\`\`\`` }, small(60), to()));
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) { expect(part).toMatch(/^```ts\n(a = 1;\n)+```$/); expect(part!.length).toBeLessThanOrEqual(60); }
    expect(parts.join("").match(/a = 1;/g)).toHaveLength(12);
  });

  it("always ends, and fits, whatever the text and the limit", () => {
    for (const text of ["```" + "x".repeat(300), "https://example.com/" + "y".repeat(300), "```" + "z".repeat(50) + "\n" + "q\n".repeat(80) + "```", " \n".repeat(100) + "a"]) for (const max of [12, 40]) {
      const parts = texts(convert({ text }, small(max), to({ media: false, link: null })));
      expect(parts.length).toBeGreaterThan(0);
      for (const part of parts) { expect(part!.length).toBeLessThanOrEqual(max); expect(part!.trim()).not.toBe(""); }
    }
  });
});

describe("the marks of a text", () => {
  const text = "# Title\n**bold *both*** and *slanted*, ~~gone~~ `a**b**` [plan](https://e.com/a*b*c)\n* one\n- two";
  it("are written as the service writes them", () => {
    expect(texts(convert({ text }, small(500), to()))).toEqual([text]);
    expect(texts(convert({ text }, small(500, "messenger"), to()))).toEqual(["*Title*\n*bold _both_* and _slanted_, ~gone~ `a**b**` plan (https://e.com/a*b*c)\n- one\n- two"]);
    expect(texts(convert({ text }, small(500, "plain"), to()))).toEqual(["Title\nbold both and slanted, gone a**b** plan (https://e.com/a*b*c)\n- one\n- two"]);
  });

  it("leave alone what is no mark", () => {
    for (const same of ["2 * 3 * 4", "a_b_c", "5 ** 2"]) expect(texts(convert({ text: same }, small(500, "messenger"), to()))).toEqual([same]);
  });
});

describe("a file", () => {
  it("goes after the text, each on its own", () => {
    expect(convert({ text: "here", files: [file(), file({ ref: "f2", kind: "image", name: "a.png" })] }, can(), to())).toEqual([{ text: "here" }, { file: file() }, { file: file({ ref: "f2", kind: "image", name: "a.png" }) }]);
  });

  it("too large for its kind goes as a document, and past that by the web", () => {
    const image = file({ kind: "image", name: "a.png", bytes: 11 * 1024 * 1024 });
    expect(convert({ files: [image] }, can(), to())).toEqual([{ file: { ...image, kind: "document" } }]);
    expect(convert({ files: [{ ...image, bytes: 51 * 1024 * 1024 }] }, can(), to())).toEqual([{ text: `fileOnWeb a.png ${WEB}` }]);
  });

  it("without the permission goes by the web, and who has no web is told in a sentence", () => {
    expect(convert({ text: "here", files: [file()] }, can(), to({ media: false }))).toEqual([{ text: `here\n\nfileOnWeb plan.pdf ${WEB}` }]);
    expect(convert({ files: [file()] }, can(), to({ media: false, link: null }))).toEqual([{ text: "fileNotSent plan.pdf" }]);
  });
});

describe("the choices", () => {
  it("are buttons under the last text, or a numbered list where they do not fit", () => {
    expect(convert({ text: "Which?", choices: ["A", "B"] }, can(), to())).toEqual([{ text: "Which?", choices: ["A", "B"] }]);
    expect(convert({ text: "Which?", choices: ["A", "B", "C", "D"] }, can({ choices: 3 }), to())).toEqual([{ text: "Which?\n\n1. A\n2. B\n3. C\n4. D" }]);
  });

  it("are numbered when one of them is longer than a button takes", () => {
    const of = (length: number) => convert({ text: "Which?", choices: ["A", "b".repeat(length)] }, can({ choiceChars: 72 }), to());
    expect(of(72)).toEqual([{ text: "Which?", choices: ["A", "b".repeat(72)] }]);
    expect(of(73)).toEqual([{ text: `Which?\n\n1. A\n2. ${"b".repeat(73)}` }]);
    expect(convert({ text: "Which?", choices: ["b".repeat(73)] }, can(), to())).toEqual([{ text: "Which?", choices: ["b".repeat(73)] }]);
  });
});

it("takes little time over a text made to be slow", () => {
  const n = 40_000;
  for (const text of ["[".repeat(n), "**a".repeat(n / 2), `# ${" ".repeat(n)}x`, "*a ".repeat(n), "~~".repeat(n), "`".repeat(n), `a${" ".repeat(n)}b`, "![](".repeat(n / 2), "|".repeat(n), `|a|\n|${"-|".repeat(n)}x`, "```\n".repeat(n / 4), "\n ".repeat(n), "https://".repeat(n / 4)]) {
    for (const style of ["markdown", "messenger"] as const) {
      const began = performance.now();
      convert({ text }, small(4_096, style), to({ media: false, link: null }));
      expect(performance.now() - began, `${style} ${text.slice(0, 8)}`).toBeLessThan(1_000);
    }
  }
});

it("puts the signature on the first line, and on a file that goes alone", () => {
  expect(convert({ text: "hi" }, can(), to({ signature: "Orders" }))).toEqual([{ text: "**Orders**\nhi" }]);
  expect(convert({ text: "hi" }, small(500, "messenger"), to({ signature: "Orders" }))).toEqual([{ text: "*Orders*\nhi" }]);
  expect(convert({ text: "hi" }, small(500, "plain"), to({ signature: "Orders" }))).toEqual([{ text: "Orders\nhi" }]);
  expect(convert({ files: [file()] }, can(), to({ signature: "Orders" }))).toEqual([{ text: "**Orders**", file: file() }]);
  expect(texts(convert({ text: "0".repeat(400) }, small(100), to({ signature: "Orders" })))[0]).toBe("**Orders**\ntextInFile");
  // Where a sound takes no words beside it, they go before it.
  const alone = { ...can(), soundAlone: true as const }, sound = file({ kind: "audio" });
  expect(convert({ files: [sound] }, alone, to({ signature: "Orders" }))).toEqual([{ text: "**Orders**" }, { file: sound }]);
  expect(convert({ files: [file()] }, alone, to({ signature: "Orders" }))).toEqual([{ text: "**Orders**", file: file() }]);
  expect(convert({ files: [sound] }, can(), to({ signature: "Orders" }))).toEqual([{ text: "**Orders**", file: sound }]);
});
