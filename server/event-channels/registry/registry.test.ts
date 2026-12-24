import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { icons } from "lucide-react";

import { CHANNEL_LISTS, FLOW_ICONS, FORM_CONTROLS, type ChannelListName, type FormField } from "../../../shared/event-channel.ts";
import { optionProblems } from "../format.ts";
import type { ChannelEntry } from "./contract.ts";
import { channelLists } from "./index.ts";

const FIRST_DELIVERY: Record<ChannelListName, string[]> = {
  nodes: ["source", "split", "subject", "decide", "state", "wait", "wake"],
  operators: ["equals", "not-equals", "in", "not-in", "filled", "null", "absent", "changed", "above", "below"],
  sources: ["webhook", "poll"],
  auth: ["header-secret", "path-secret", "hmac-sha256", "hmac-timestamp"],
  verify: ["none", "query-echo", "body-echo"],
  body: ["json", "form"],
  read: ["trim", "lowercase", "digits", "epoch-seconds", "epoch-ms"],
  kinds: ["id", "number", "boolean", "date", "choice", "text"],
  distribute: ["least-busy", "round-robin"],
  calls: ["mcp", "app", "http", "script"],
  pages: ["link", "url", "token", "number"],
  signals: ["bot", "failed", "unanswered"],
};

const version = (text: string) => text.split(".").map(Number).reduce((sum, part) => sum * 10_000 + part, 0);
const app = (JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { version: string }).version;

function leaves(shape: z.ZodRawShape, prefix = ""): { name: string; optional: boolean }[] {
  return Object.entries(shape).flatMap(([key, type]) => {
    const optional = type instanceof z.ZodOptional;
    const inner = optional ? type.unwrap() : type;
    return inner instanceof z.ZodObject ? leaves(inner.shape, `${prefix}${key}.`) : [{ name: `${prefix}${key}`, optional }];
  });
}

const entries = CHANNEL_LISTS.flatMap((list) => (channelLists[list] as readonly ChannelEntry[]).map((entry) => ({ list, entry, id: `${list}/${entry.name}` })));

describe("the registries of an event channel", () => {
  it.each(CHANNEL_LISTS)("%s holds the first delivery's entries, each once", (list) => {
    expect(channelLists[list].map((entry) => entry.name)).toEqual(FIRST_DELIVERY[list]);
  });

  it("gives every option one control the page has, and every control an option", () => {
    const wrong = entries.flatMap(({ entry, id }) => {
      const options = leaves(entry.options(channelLists)).map(({ name, optional }) => `${name}${optional ? "?" : ""}`).sort();
      const controls = entry.form.map((field: FormField) => `${field.name}${field.optional ? "?" : ""}`).sort();
      const unknown = entry.form.filter((field) => !FORM_CONTROLS.includes(field.control)
        || (field.control === "choice") !== Boolean(field.choices) || ["entry", "entries", "named-entries"].includes(field.control) !== Boolean(field.list));
      return JSON.stringify(options) === JSON.stringify(controls) && !unknown.length ? [] : [`${id}: ${options} / ${controls}`];
    });
    expect(wrong).toEqual([]);
    expect(entries.length).toBeGreaterThan(0);
  });

  it("says how a picked entry is written, as the option takes it", () => {
    const picks = entries.flatMap(({ list, entry, id }) => entry.form.filter(({ control }) => control === "entry").map((field) => ({ list, entry, field, id: `${id}.${field.name}` })));
    const wrong = picks.filter(({ entry, field }) => {
      if (field.writes === "beside") return entry.variant?.key !== field.name || entry.variant.list !== field.list;
      const { name, examples } = channelLists[field.list!][0]!, option = field.name.split(".").reduce<z.ZodRawShape | z.ZodType>((shape, key) => {
        const one = (shape as z.ZodRawShape)[key] as z.ZodType, inner = one instanceof z.ZodOptional ? one.unwrap() as z.ZodType : one;
        return inner instanceof z.ZodObject ? inner.shape : inner;
      }, entry.options(channelLists)) as z.ZodType;
      const alone = option.safeParse(name).success, whole = option.safeParse({ kind: name, ...examples.valid }).success;
      return field.writes === "name" ? !alone || whole : alone || !whole;
    });
    expect(wrong.map(({ id }) => id)).toEqual([]);
    expect(picks.length).toBeGreaterThan(4);
  });

  it("takes each entry's valid example and refuses its invalid one", () => {
    expect(entries.filter(({ list, entry }) => optionProblems(channelLists, list, entry.name, entry.examples.valid).length).map(({ id }) => id)).toEqual([]);
    expect(entries.filter(({ list, entry }) => !optionProblems(channelLists, list, entry.name, entry.examples.invalid).length).map(({ id }) => id)).toEqual([]);
    expect(entries.length).toBeGreaterThan(0);
  });

  it("dates each entry with a DmzBot version that exists, and explains it to a bot", () => {
    expect(entries.filter(({ entry }) => !/^\d+\.\d+\.\d+$/.test(entry.since) || version(entry.since) > version(app)).map(({ id }) => id)).toEqual([]);
    expect(entries.filter(({ entry }) => !entry.guide.line || entry.guide.line.length > 100 || entry.guide.detail.length < 20).map(({ id }) => id)).toEqual([]);
    expect(entries.length).toBeGreaterThan(0);
  });

  it("says of every option whether changing it asks a person", () => {
    const wrong = entries.filter(({ entry }) => JSON.stringify(Object.keys(entry.approval ?? { "none said": 1 }).sort()) !== JSON.stringify(entry.form.map((field) => field.name).sort()));
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it("draws every node with an icon there is, and takes its ways out from an option it has", () => {
    expect(FLOW_ICONS.filter((name) => !Object.hasOwn(icons, name.replace(/(?:^|-)(\w)/g, (_all, letter: string) => letter.toUpperCase())))).toEqual([]);
    expect(channelLists.nodes.filter(({ icon }) => !FLOW_ICONS.includes(icon)).map((node) => node.name)).toEqual([]);
    const each = channelLists.nodes.flatMap(({ name, links: { ways }, form }) => (ways && "each" in ways ? [{ name, there: form.some((field) => field.name === ways.each) }] : []));
    expect(each).toEqual([{ name: "decide", there: true }]);
  });

  it("gives every node a part to play and every operator a test", () => {
    expect(channelLists.nodes.filter((node) => Boolean(node.unpack) !== Boolean(node.itemsAt)).map((node) => node.name)).toEqual([]);
    expect(channelLists.nodes.filter((node) => Number(Boolean(node.links.start)) + Number(Boolean(node.run)) + Number(Boolean(node.unpack)) !== 1).map((node) => node.name)).toEqual([]);
    expect(channelLists.operators.filter((operator) => !operator.test).map((operator) => operator.name)).toEqual([]);
  });
});
