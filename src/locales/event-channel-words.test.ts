import { describe, expect, it } from "vitest";

import { CARD_KEYS } from "../../server/event-channels/card.ts";
import { channelCatalog } from "../../server/event-channels/catalog.ts";
import { TRADE_WORDS } from "../../server/event-channels/testing/trade-words.ts";
import { CHANNEL_LISTS } from "../../shared/event-channel.ts";
import en from "./en.json";
import pt from "./pt-br.json";

const mine = (words: Record<string, string>) => Object.entries(words).filter(([key]) => key.startsWith("eventChannel."));

describe.each([["en", en], ["pt-br", pt]] as [string, Record<string, string>][])("the words of an event channel's types in %s", (_language, words) => {
  it("cover every entry, option, choice and phrase of the card, and none is left from a type that is gone", () => {
    const { lists } = channelCatalog();
    const used = CHANNEL_LISTS.flatMap((list) => lists[list]).flatMap((entry) => [entry.label, entry.help,
      ...entry.form.flatMap((field) => [field.label, ...Object.values(field.choiceLabels ?? {})])]).concat(lists.nodes.flatMap((node) => Object.values(node.wayLabels ?? {})), CARD_KEYS);
    expect(used.length).toBeGreaterThan(0);
    expect(mine(words).map(([key]) => key).sort()).toEqual(used.sort());
  });

  it("fill the same values as in English in every phrase of the card", () => {
    const holes = (phrase: string | undefined) => [...(phrase ?? "").matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();
    for (const key of CARD_KEYS) expect(holes(words[key]), key).toEqual(holes((en as Record<string, string>)[key]));
  });

  it("name no trade", () => {
    expect(mine(words).filter(([, text]) => TRADE_WORDS.test(text))).toEqual([]);
  });
});
