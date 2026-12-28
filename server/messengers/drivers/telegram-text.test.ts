import { describe, expect, it } from "vitest";

import { fromTelegram, toTelegram, type Entity } from "./telegram-text.ts";

/** Each entity as its type and the text it covers, the way the service reads it. */
const read = ({ text, entities }: { text: string; entities: readonly Entity[] }) =>
  ({ text, marks: entities.map(({ type, offset, length, url, language }) => [type, text.slice(offset, offset + length), ...(url ? [url] : []), ...(language ? [language] : [])]) });
const sent = (markdown: string) => read(toTelegram(markdown));

describe("what a bot wrote, for Telegram", () => {
  it.each<[string, string, string, string[][]]>([
    ["bold", "a **b c** d", "a b c d", [["bold", "b c"]]],
    ["bold by underscores", "a __b__ d", "a b d", [["bold", "b"]]],
    ["italic", "a *b* and _c_", "a b and c", [["italic", "b"], ["italic", "c"]]],
    ["struck", "a ~~b~~", "a b", [["strikethrough", "b"]]],
    ["bold and italic together", "***a***", "a", [["bold", "a"], ["italic", "a"]]],
    ["one inside the other", "**a *b* c**", "a b c", [["bold", "a b c"], ["italic", "b"]]],
    ["code", "run `a **b**` now", "run a **b** now", [["code", "a **b**"]]],
    ["code with a tick inside", "``a`b``", "a`b", [["code", "a`b"]]],
    ["a title", "## A **b** c ##\nd", "A b c\nd", [["bold", "A b c"]]],
    ["a link", "see [the page](https://a.example/x_(y)?q=1)", "see the page", [["text_link", "the page", "https://a.example/x_(y)?q=1"]]],
    ["a bold link", "**[a](https://a.example)**", "a", [["bold", "a"], ["text_link", "a", "https://a.example"]]],
    ["a link named by its address", "[https://a.example](https://a.example)", "https://a.example", []],
    ["a list", "* a\n+ b\n- c", "- a\n- b\n- c", []],
    ["an escaped mark", "\\*a\\* 2\\_b", "*a* 2_b", []],
  ])("gives %s its place", (_name, markdown, text, marks) => {
    expect(sent(markdown)).toEqual({ text, marks });
  });

  it("gives a block its language, and closes one left open", () => {
    expect(sent("a\n```ts\nconst x = `1`;\n**y**\n```\nb")).toEqual({ text: "a\nconst x = `1`;\n**y**\nb", marks: [["pre", "const x = `1`;\n**y**", "ts"]] });
    expect(sent("```\nx\ny")).toEqual({ text: "x\ny", marks: [["pre", "x\ny"]] });
  });

  it("counts as the service does, in UTF-16", () => {
    expect(toTelegram("👍🏽 **olá 👋**!")).toEqual({ text: "👍🏽 olá 👋!", entities: [{ type: "bold", offset: 5, length: 6 }] });
  });

  it.each(["2 * 3 * 4", "a ** b", "**a", "a*b*c", "snake_case_name", "~a~", "---", "****", "`a", "[a](b c)", "[a]", "<b>x</b> & <a href=\"https://e.example\">y</a>", "https://a.example/_x_/*y*"])("leaves %s as it was", (text) => {
    expect(toTelegram(text)).toEqual({ text, entities: [] });
  });

  it("shows an address that is not of the web, and never hides it under a word", () => {
    expect(sent("[open](javascript:alert)")).toEqual({ text: "open (javascript:alert)", marks: [] });
    expect(sent("[me](tg://user?id=1)")).toEqual({ text: "me (tg://user?id=1)", marks: [] });
  });

  it("puts no mark over code, which takes none", () => {
    expect(sent("**a `b` c**")).toEqual({ text: "a b c", marks: [["bold", "a "], ["code", "b"], ["bold", " c"]] });
    expect(sent("[a `b`](https://a.example)")).toEqual({ text: "a b", marks: [["text_link", "a b", "https://a.example"]] });
  });

  it("never sends nothing", () => {
    expect(toTelegram("```\n```")).toEqual({ text: "```\n```", entities: [] });
  });

  it("is never longer than what was written, and every place is inside the text and nested", () => {
    let seed = 7;
    const next = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;
    const parts = ["*", "**", "_", "__", "~~", "`", "``", "```", "\n", " ", "a", "é", "👍", "[", "]", "(", ")", "](https://a.example)", "[a](tg:x)", "# ", "\\", "!", "https://b.example/_c_"];
    for (let round = 0; round < 1_000; round++) {
      const markdown = Array.from({ length: 1 + next(40) }, () => parts[next(parts.length)]!).join("");
      const { text, entities } = toTelegram(markdown);
      expect(text.length, markdown).toBeLessThanOrEqual(markdown.length);
      for (const [at, one] of entities.entries()) {
        expect(one.length > 0 && one.offset >= 0 && one.offset + one.length <= text.length, markdown).toBe(true);
        for (const other of entities.slice(at + 1)) {
          const [a, b, c, d] = [one.offset, one.offset + one.length, other.offset, other.offset + other.length];
          expect(b <= c || d <= a || (a <= c && d <= b) || (c <= a && b <= d), markdown).toBe(true);
        }
      }
    }
  });

  it.each(["*a", "**a** ", "_", "`", "``a", "[", "[a](", "[a](b(", "~~", "\\", "# ", "```\n", "https://"])("takes time in proportion to the text: %s", (part) => {
    const at = performance.now();
    toTelegram(part.repeat(1_048_576 / part.length));
    expect(performance.now() - at).toBeLessThan(10_000);
  });
});

describe("what a person wrote, from Telegram", () => {
  const link = (offset: number, length: number, url = "https://b.example/") => ({ type: "text_link", offset, length, url });

  it("shows the address under a word", () => {
    expect(fromTelegram("👍 click here, please", [{ type: "bold", offset: 0, length: 2 }, link(9, 4)])).toBe("👍 click here (https://b.example/), please");
    expect(fromTelegram("a b", [link(2, 1, "https://y.example"), link(0, 1, "https://x.example")])).toBe("a (https://x.example) b (https://y.example)");
  });

  it("says an address once, and keeps it on its line", () => {
    expect(fromTelegram("https://b.example/", [link(0, 18)])).toBe("https://b.example/");
    expect(fromTelegram("a", [link(0, 1, "https://b.example/\nx")])).toBe("a (https://b.example/ x)");
  });

  it("lets go of a place that makes no sense", () => {
    for (const odd of [link(-1, 2), link(0, 99), link(0.5, 1), link(0, 0), { type: "text_link", offset: 0, length: 1 }, { type: "text_link", offset: "0", length: 1, url: "https://b.example" }, null, 7]) {
      expect(fromTelegram("abc", [odd])).toBe("abc");
    }
    expect(fromTelegram("abc", undefined)).toBe("abc");
    expect(fromTelegram("abc", "x")).toBe("abc");
  });
});
