import { describe, expect, it } from "vitest";

import { initialGreeting, initialGreetingMessage, setupChoices, setupRequestLine } from "./initial-greeting.ts";

describe("the line after Set me up", () => {
  it("is written in the app's language, by region, with English for any other", () => {
    expect(setupRequestLine("en")).toBe(
      "Great. Tell me what you'd like help with, in your own words, and I'll set myself up for it. For example: \"sort my inbox every morning\" or \"research our competitors every week\".",
    );
    expect(setupRequestLine("pt-BR")).toMatch(/^Ótimo\. Me conte/);
    for (const dropped of ["fr", "es-MX", "it", "zh", "ko"]) expect(setupRequestLine(dropped)).toBe(setupRequestLine("en"));
    expect(setupRequestLine(undefined)).toBe(setupRequestLine("en"));
  });

  it("leaves the greeting itself as it was", () => {
    expect(initialGreeting("Ava", "en")).toBe("Hi, I'm Ava. What would you like me to do?");
  });
});

describe("a new bot's greeting", () => {
  it("names the person by their first name, in the app's language", () => {
    expect(initialGreeting("Scout", "en", "Marina Reis")).toBe("Hi Marina, I'm Scout. What would you like me to do?");
    expect(initialGreeting("Scout", "en", "  Ana  María ")).toBe("Hi Ana, I'm Scout. What would you like me to do?");
    expect(initialGreeting("Scout", "pt-BR", "João")).toBe("Oi João, eu sou Scout. O que você gostaria que eu fizesse?");
  });

  it("names no one when the person has not given a name", () => {
    for (const person of [undefined, "", "   "]) {
      expect(initialGreeting("Scout", "en", person)).toBe("Hi, I'm Scout. What would you like me to do?");
    }
  });
});

describe("a language the app dropped", () => {
  it("greets, asks and offers the setup answers in English", () => {
    for (const language of ["es", "ko", "it", "zh", "zh-CN", "zh-TW", "zh-Hant"]) {
      expect(initialGreeting("Sunny", language), language).toBe("Hi, I'm Sunny. What would you like me to do?");
      expect(setupChoices(language), language).toEqual(setupChoices("en"));
    }
    expect(initialGreetingMessage("Sunny", () => "zh", true)).toMatchObject({ text: "Hi, I'm Sunny. What would you like me to do?", setupOffer: true });
  });
});
