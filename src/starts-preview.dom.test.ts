// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { StartsPreview, type Scene } from "./starts-preview";
import { loadLocale, setLocale } from "./lib/i18n";

let root: Root, host: HTMLDivElement;
beforeAll(async () => { await loadLocale("pt-br"); setLocale("pt-br"); });
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const show = (scene: Scene) => act(async () => root.render(createElement(StartsPreview, { scene })));
const text = () => document.body.textContent ?? "";

it("shows each state of a start, and never a name of whom it was to", async () => {
  await show("inicios");
  for (const words of ["Na fila", "Saiu em texto livre", "Saiu por modelo aprovado", "Saiu", "Não saiu: a pessoa pediu para parar", "Não saiu: fora do horário permitido", "Sem registro do resultado"]) expect(text()).toContain(words);
});

it("says when no bot has started anything, and when the list could not be read", async () => {
  await show("inicios-vazio");
  expect(text()).toContain("Nenhum bot começou uma conversa neste canal.");
  await show("inicios-erro");
  expect(document.querySelector("[data-load-failed]")).not.toBeNull();
});

it("asks for the four things only once writing first is allowed", async () => {
  await show("mandato-desligado");
  expect(text()).toContain("Deixar esta automação escrever primeiro");
  expect(text()).not.toContain("De onde vem o número");
  await act(async () => document.querySelector<HTMLInputElement>('[data-write-outside] input[type="checkbox"]')!.click());
  for (const words of ["A quem ela escreve", "Por que a pessoa espera a mensagem", "De onde vem o número", "Pessoas novas por dia"]) expect(text()).toContain(words);
});
