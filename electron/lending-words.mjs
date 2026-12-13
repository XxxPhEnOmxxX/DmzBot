// The activity log's words in each language the app speaks, for main's own window of it. The packaged app ships the
// renderer's catalog only inside its page bundle, so main keeps these keys itself; a test holds them equal to src/locales.

export const WORDS = Object.freeze({
  "en": Object.freeze({
    "lending.activity.title": "Activity on this computer",
    "lending.activity.empty": "Nothing yet. Every request from its bots will be listed here, including refused ones.",
    "lending.activity.refused": "refused",
    "lending.action.listFiles": "Listed a folder",
    "lending.action.readFile": "Read a file",
    "lending.action.writeFile": "Saved a file",
    "lending.action.deleteFile": "Deleted a file",
    "lending.action.runCommand": "Ran a command",
    "lending.action.screenTools": "Checked the app and screen controls",
    "lending.action.screen": "Used apps and screen",
    "lending.action.website": "Opened a website",
    "lending.action.chrome": "Used your Chrome",
    "lending.action.invalid": "Malformed request",
    "lending.action.other": "Other request",
  }),
  "pt-br": Object.freeze({
    "lending.activity.title": "Atividade neste computador",
    "lending.activity.empty": "Nada ainda. Todo pedido dos bots de lá vai aparecer aqui, inclusive os recusados.",
    "lending.activity.refused": "recusado",
    "lending.action.listFiles": "Listou o conteúdo de uma pasta",
    "lending.action.readFile": "Leu um arquivo",
    "lending.action.writeFile": "Salvou um arquivo",
    "lending.action.deleteFile": "Excluiu um arquivo",
    "lending.action.runCommand": "Executou um comando",
    "lending.action.screenTools": "Verificou os controles de apps e de tela",
    "lending.action.screen": "Usou apps e a tela",
    "lending.action.website": "Abriu um site",
    "lending.action.chrome": "Usou seu Chrome",
    "lending.action.invalid": "Pedido malformado",
    "lending.action.other": "Outro pedido",
  }),
});

const ALIASES = Object.freeze({ pt: "pt-br" });

/** The words for `locale` (a language tag such as "de" or "pt-BR"), found the way the page finds its language; English
 * for any other. */
export function wordsFor(locale) {
  for (let candidate = typeof locale === "string" ? locale.toLowerCase() : ""; candidate;) {
    const code = ALIASES[candidate] ?? candidate;
    if (Object.hasOwn(WORDS, code)) return { ...WORDS.en, ...WORDS[code] };
    const cut = candidate.lastIndexOf("-");
    if (cut < 0) break;
    candidate = candidate.slice(0, cut);
  }
  return WORDS.en;
}
