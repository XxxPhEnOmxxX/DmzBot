import { afterEach, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { updaterMessage } from "@/lib/updater";

afterEach(() => setLocale("en"));

it("shows the updater's own message when main sent no code, in any language", () => {
  const state = { status: "handed-off", message: "The install did not finish: The install took too long." } as const;
  expect(updaterMessage(state)).toBe(state.message);
  setLocale("pt-br");
  expect(updaterMessage(state)).toBe(state.message);
  const failed = { status: "error", message: "Couldn't check for updates. Offline detail" } as const;
  expect(updaterMessage(failed)).toBe(failed.message);
  expect(updaterMessage({ ...failed, messageCode: "network" })).toBe("O download da atualização foi interrompido ou o servidor está indisponível. Confira sua conexão e tente novamente.");
  setLocale("en");
  expect(updaterMessage({ ...failed, messageCode: "network" })).not.toContain("Offline detail");
});

it("says the updater's own words in the app's language, and keeps a message main could not classify", () => {
  setLocale("pt-br");
  expect(updaterMessage({ status: "error", message: "Not enough disk space to prepare the update. Free some space, then try again.", messageCode: "disk" }))
    .toBe("Não há espaço em disco suficiente para preparar a atualização. Libere espaço e tente novamente.");
  const restart = { status: "error", retryable: false, message: "Not enough disk space… Quit and reopen DmzBot before trying the update again.", messageCode: "disk" } as const;
  expect(updaterMessage(restart)).toMatch(/Libere espaço e tente novamente\. Saia e abra o DmzBot de novo antes de tentar a atualização novamente\.$/);
  expect(updaterMessage(restart, { restart: false })).toBe("Não há espaço em disco suficiente para preparar a atualização. Libere espaço e tente novamente.");
  expect(updaterMessage({ status: "error", message: "HttpError: 418" })).toBe("HttpError: 418");
  expect(updaterMessage(null)).toBeUndefined();
  setLocale("en");
  expect(updaterMessage({ status: "installing", message: "Restart is taking longer than expected. Quit and reopen DmzBot to finish the update.", messageCode: "slowRestart" }))
    .toBe("Restart is taking longer than expected. Quit and reopen DmzBot to finish the update.");
});
