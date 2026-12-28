import { describe, expect, it } from "vitest";

import { sameTextOf } from "./same-text.ts";

const same = (one: string, other: string, [name, another]: [string?, string?] = []) => sameTextOf(one, name) === sameTextOf(other, another);

describe("one text sent to many", () => {
  it.each([
    ["spaces and lines", "Seu pedido chegou.", " Seu  pedido\nchegou. "],
    ["capitals, accents and punctuation", "Sua cotação está pronta!", "sua cotacao, ESTA pronta"],
    ["accents written in two characters", "cotação", "cotac\u0327a\u0303o"],
    ["emojis", "Seu pedido chegou 🎉", "Seu pedido chegou 👍🏽"],
    ["the time and the value", "Entrega às 9h30, total R$ 120,00", "Entrega às 14h05, total R$ 87,50"],
    ["characters nobody sees", "Seu pedido chegou", "Seu pe\u200bdido che\u00adgou"],
    ["a greeting", "Bom dia! Seu pedido chegou.", "Oi, seu pedido chegou."],
    ["characters nobody sees in a greeting", "O\u200bi, seu pedido chegou.", "Seu pedido chegou."],
    ["no greeting", "Olá, seu pedido chegou.", "Seu pedido chegou."],
    ["two greetings", "Oi, tudo bem? Seu pedido chegou.", "Olá, boa tarde! Seu pedido chegou."],
    ["a greeting with a name nobody told the server", "Oi Rui, seu pedido chegou.", "Bom dia, dona Ana Maria! Seu pedido chegou."],
    ["a greeting in English", "Hi John, your order is here.", "Good morning! Your order is here."],
  ])("is the same with other %s", (_what, one, other) => {
    expect(same(one, other)).toBe(true);
  });

  it("is the same with the name of who gets it anywhere, whole or in part", () => {
    expect(same("O pedido de Rui Sá chegou, Rui.", "O pedido de Ana Lúcia chegou, Ana.", ["Rui Sá", "Ana Lucia"])).toBe(true);
    expect(same("Oi Rui seu pedido chegou", "Oi Ana seu pedido chegou", ["Rui", "Ana"])).toBe(true);
  });

  it("takes a name out only as a word, and a greeting only from the start", () => {
    expect(same("Anabela chegou", "bela chegou", ["Ana", "Rui"])).toBe(false);
    expect(same("Ele mandou um oi", "Ele mandou um")).toBe(false);
    expect(same("Oitenta caixas", "tenta caixas")).toBe(false);
  });

  it("is another when a word is, also right after the greeting", () => {
    expect(same("Seu pedido chegou.", "Seu pedido atrasou.")).toBe(false);
    expect(same("Oi, pedido pronto. Pode buscar.", "Oi, pedido atrasado. Pode buscar.")).toBe(false);
    expect(same("Oi, seu pedido chegou.", "Oi, seu pedido atrasou.")).toBe(false);
    expect(same("Oi! Rui, chegou.", "Oi! Amanhã, chegou.")).toBe(false);
  });

  it("knows other alphabets", () => {
    expect(same("Ваш заказ готов", "Ваш заказ отменён")).toBe(false);
  });
});
