// The lines the Chief says in a new Cloud's first hour and in the recap after it. The server writes these messages, so
// their words come from here in the person's language, not from the app's packs.
import { byLanguage } from "../language.ts";

type Count = (n: number) => string;

export interface FirstHourWords {
  greeting(name: string | undefined, bot: string): string;
  /** The greeting for someone whose own bots (`arrived`, by name) are already here: moved from their computer, or made. */
  arrivedGreeting(name: string | undefined, bot: string, arrived: readonly string[]): string;
  /** The connect offer, with why: the cards for Gmail and Google Calendar follow it. */
  connect: string;
  /** The apps came in but the first look failed twice: which are in, and how to get the look. */
  lookLater(apps: string, count: number): string;
  briefOn: string;
  phoneTitle: string;
  phoneBody: string;
  phoneButton: string;
  firstLookReady: string;
  firstBriefReady: string;
  sorted: Count;
  /** "sorted" in the day-two recap, naming the morning brief the sorting was for. */
  briefSorted: Count;
  drafted: Count;
  prepped: Count;
  routines: Count;
  list(items: readonly string[]): string;
  time(minutes: number): string;
  recap(done: string, time: string): string;
  overnight(done: string): string;
}

/** Rounded the way a person says it: five-minute steps under an hour, "an hour" up to 90 minutes, whole hours after. */
export function roundedTime(minutes: number): { unit: "minutes" | "hours"; n: number } {
  const fives = Math.max(5, Math.round(minutes / 5) * 5);
  if (fives < 60) return { unit: "minutes", n: fives };
  return { unit: "hours", n: minutes < 90 ? 1 : Math.round(minutes / 60) };
}

const joined = (items: readonly string[], and: string, comma = ", "): string =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(comma)}${and}${items.at(-1)}`;

const en: FirstHourWords = {
  greeting: (name, bot) => `Hi${name ? ` ${name}` : ""}! I'm ${bot}, your Chief of Staff. I live on the Cloud, so I keep working while your computer is off. What do you want off your plate?`,
  arrivedGreeting: (name, bot, arrived) => {
    const one = arrived.length === 1;
    const who = one ? arrived[0] : arrived.length === 2 ? `${arrived[0]} and ${arrived[1]}` : `Your ${arrived.length} bots`;
    return `Hi${name ? ` ${name}` : ""}! ${who} ${one ? "is" : "are"} here now and ${one ? "keeps" : "keep"} working while your computer is off. I'm ${bot}, your Chief of Staff on this Cloud: carry on with ${one ? arrived[0] : "them"} as before, or tell me what else you want off your plate.`;
  },
  connect: "So I can see what needs you today, connect Gmail and Google Calendar. It's one sign-in each. I only read and write drafts: nothing is sent, accepted or deleted without you.",
  lookLater: (apps, count) => `${apps} ${count === 1 ? "is" : "are"} connected, but I couldn't take my first look just now. Ask me "what needs me today?" whenever you like and I'll look then.`,
  briefOn: "Every morning at 8 I'll send you a brief of what needs you.",
  phoneTitle: "Get me on your phone",
  phoneBody: "Your morning brief and anything that needs you will reach you there.",
  phoneButton: "Connect your phone",
  firstLookReady: "Your first look is ready",
  firstBriefReady: "Your first brief is ready",
  sorted: (n) => `sorted ${n} email${n === 1 ? "" : "s"}`,
  briefSorted: (n) => `sorted ${n} email${n === 1 ? "" : "s"} for your morning brief`,
  drafted: (n) => `drafted ${n} repl${n === 1 ? "y" : "ies"}`,
  prepped: (n) => `prepped ${n} meeting${n === 1 ? "" : "s"}`,
  routines: (n) => `ran ${n} routine${n === 1 ? "" : "s"}`,
  list: (items) => joined(items, " and "),
  time: (minutes) => { const { unit, n } = roundedTime(minutes); return unit === "minutes" ? `about ${n} minutes` : n === 1 ? "about an hour" : `about ${n} hours`; },
  recap: (done, time) => `So far I've ${done}: ${time} back.`,
  overnight: (done) => `While you slept, I ${done}.`,
};

const ptBr: FirstHourWords = {
  greeting: (name, bot) => `Oi${name ? `, ${name}` : ""}! Eu sou o ${bot}, seu chefe de gabinete. Eu moro na sua Cloud, então continuo trabalhando mesmo com seu computador desligado. O que você quer tirar das suas costas?`,
  arrivedGreeting: (name, bot, arrived) => {
    const one = arrived.length === 1;
    const who = one ? arrived[0] : arrived.length === 2 ? `${arrived[0]} e ${arrived[1]}` : `Seus ${arrived.length} bots`;
    return `Oi${name ? `, ${name}` : ""}! ${who} ${one ? "já está" : "já estão"} aqui e ${one ? "continua" : "continuam"} trabalhando mesmo com seu computador desligado. Eu sou o ${bot}, seu chefe de gabinete nesta Cloud: continue com ${one ? arrived[0] : "eles"} como antes, ou me diga o que mais você quer tirar das suas costas.`;
  },
  connect: "Para eu ver o que precisa de você hoje, conecte o Gmail e o Google Agenda. É um login para cada um. Eu só leio e escrevo rascunhos: nada é enviado, aceito ou apagado sem você.",
  lookLater: (apps) => `${apps}: conectado. Não consegui dar uma primeira olhada agora. Me pergunte "o que precisa de mim hoje?" quando quiser, e eu olho na hora.`,
  briefOn: "Toda manhã às 8 eu te mando um resumo do que precisa de você.",
  phoneTitle: "Me leve no seu celular",
  phoneBody: "Seu resumo da manhã e tudo o que precisar de você vão chegar lá.",
  phoneButton: "Conectar seu celular",
  firstLookReady: "Sua primeira visão geral está pronta",
  firstBriefReady: "Seu primeiro resumo está pronto",
  sorted: (n) => `organizei ${n} e-mail${n === 1 ? "" : "s"}`,
  briefSorted: (n) => `organizei ${n} e-mail${n === 1 ? "" : "s"} para o seu resumo da manhã`,
  drafted: (n) => `rascunhei ${n} resposta${n === 1 ? "" : "s"}`,
  prepped: (n) => `preparei ${n} reuni${n === 1 ? "ão" : "ões"}`,
  routines: (n) => `rodei ${n} rotina${n === 1 ? "" : "s"}`,
  list: (items) => joined(items, " e "),
  time: (minutes) => { const { unit, n } = roundedTime(minutes); return unit === "minutes" ? `cerca de ${n} minutos` : n === 1 ? "cerca de uma hora" : `cerca de ${n} horas`; },
  recap: (done, time) => `Até agora, ${done}: ${time} de volta para você.`,
  overnight: (done) => `Enquanto você dormia, ${done}.`,
};

const WORDS = { en, "pt-br": ptBr };

export const FIRST_HOUR_LANGUAGES = Object.keys(WORDS);
export const firstHourWords = (language: string | undefined): FirstHourWords => byLanguage(WORDS, language);
