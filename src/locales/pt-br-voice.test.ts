import { describe, expect, it } from "vitest";

import pt from "./pt-br.json";

const portuguese = pt as Record<string, string>;
const prose = (text: string) => text.replace(/\{\w+\}/g, "X").replace(/`[^`]*`/g, "");

/** Errors whose way out sits next to them: a button, or a second line with the step. */
const STEP_BESIDE: Record<string, string> = {
  "pdf.pageFailed": "a Try again button under it",
  "chat.newChatUnsent": "the reason and a Try again button follow it",
  "chat.goals.loadFailed": "a Try again button beside it",
  "chat.handoffExchange.failed": "a Try again button under it",
  "computer.preview.cantConnect": "the problem and a retry button follow it",
  "computer.screen.error": "the choose-a-screen button under it",
  "computer.screen.displayFailed": "the choose-a-screen button under it",
  "connectors.savedKeysUnreadable": "the reset button beside it",
  "teamFiles.loadFailed": "a Try again button under it",
  "publishedApps.loadFailed": "a Try again button under it",
  "localApps.loadFailed": "a Try again button beside it",
  "localApps.view.loadFailed": "a Try again button beside it",
  "homeScreen.offline": "a title: homeScreen.offlineBack and a retry button follow it",
  "homeScreen.offlineNamed": "a title: homeScreen.offlineBack and a retry button follow it",
  "attach.imageFailed": "a Try again button under it",
  "computerAsk.state.failed": "computerAsk.reason.* follows it",
  "settings.state.unreachable": "a Try again button beside it",
  "changes.failed": "a Try again button under it",
  "room.feed.loadFailed": "a Try again button beside it",
  "native.update.noAdmin": "the steps to install by hand follow it (electron/updater-coordinator.mjs handOff)",
  "grokMove.history.failed": "a note inside grokMove.movedNoChat: the bot moved, and nothing is left to do",
  "serverSetup.fail.resolve": "serverSetup.next.* follows it",
  "serverSetup.fail.unreachable": "serverSetup.next.* follows it",
  "serverSetup.fail.ssh": "serverSetup.next.* follows it",
  "serverSetup.fail.package": "serverSetup.next.* follows it",
  "serverSetup.fail.folder": "serverSetup.next.* follows it",
  "serverSetup.fail.tunnel": "serverSetup.next.* follows it",
};

/** A window title, a variable's legend or a counter, where the dash separates two parts instead of joining clauses. */
const DASH_ALLOWED = [
  "native.title.connected", "native.title.hosted", "team.defaults.title", "botIdentity.soul.bytesOver",
  "apiInstances.customHeadersVarThreadId", "apiInstances.customHeadersVarBotId", "apiInstances.customHeadersVarTurnId",
  "apiInstances.customHeadersVarProviderId",
];

/** A whole sentence (it ends in a full stop) that only says something could not be done. Short labels have no full stop. */
const deadEnd = (text: string) => /^[^.:;!?]*não foi possível[^.:;!?]*\.$/iu.test(prose(text));
const dashed = (text: string) => / — /u.test(text);

const BANNED: ReadonlyArray<readonly [string, RegExp, string]> = [
  ["motor", /\bmotor(?:es)?\b|\bmecanismos?\b/iu, "IA"],
  ["emprestar", /\bemprest\w*/iu, "compartilhar, or deixar … usar"],
  ["Falha ao", /\b(?:falha|erro) ao\b/iu, "Não foi possível…"],
  ["deletar", /\b(?:delet|reset|set)ar\b|\blogar\b/iu, "excluir, redefinir, definir, entrar"],
  ["gerundismo", /\b(?:vamos|vai|vou|irá|irão) estar \w+ndo\b/iu, "the plain future"],
  ["exclamation mark", /!/u, "a full stop"],
];
const bannedIn = (text: string) => BANNED.filter(([, pattern]) => pattern.test(prose(text))).map(([word, , say]) => `"${word}" (say ${say})`);

describe("the Portuguese voice (docs/localization-pt-br.md)", () => {
  it("gives a next step in every error sentence, or has one beside it", () => {
    const offending = Object.entries(portuguese).filter(([key, text]) => deadEnd(text) && !Object.hasOwn(STEP_BESIDE, key)).map(([key, text]) => `${key}: ${text}`);
    expect(offending).toEqual([]);
  });

  it("joins clauses without an em dash", () => {
    const offending = Object.entries(portuguese).filter(([key, text]) => dashed(text) && !DASH_ALLOWED.includes(key)).map(([key, text]) => `${key}: ${text}`);
    expect(offending).toEqual([]);
  });

  it("uses none of the words the guide retires", () => {
    expect(Object.entries(portuguese).flatMap(([key, text]) => bannedIn(text).map((what) => `${key}: ${what}`))).toEqual([]);
  });

  it("presents the partnership where the company is introduced", () => {
    expect(portuguese["about.tagline"]).toContain("{company}, parceria entre Megatech e DMZ Soluções");
  });

  it("allows only what still needs it", () => {
    expect(Object.keys(STEP_BESIDE).filter((key) => !deadEnd(portuguese[key] ?? ""))).toEqual([]);
    expect(DASH_ALLOWED.filter((key) => !dashed(portuguese[key] ?? ""))).toEqual([]);
  });

  it("catches a dead end and lets a label, a reason or a step through", () => {
    for (const bad of ["Não foi possível salvar esta foto.", "Não foi possível importar {names}."]) expect(deadEnd(bad), bad).toBe(true);
    for (const good of ["Não foi possível copiar", "Não foi possível salvar esta foto. Tente novamente.", "Não foi possível abrir: {reason}."]) expect(deadEnd(good), good).toBe(false);
    for (const bad of ["Troque o motor", "Computador emprestado", "Falha ao salvar", "Pronto!", "Vamos estar enviando"]) expect(bannedIn(bad), bad).not.toEqual([]);
    for (const good of ["Compartilhar este computador", "O bot vai enviar", "Definir a cor"]) expect(bannedIn(good), good).toEqual([]);
  });
});
