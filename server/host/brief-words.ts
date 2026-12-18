// The brief is a widget the server writes, so its words come from here in the language set in Settings, not from the app's packs.
import { byLanguage } from "../language.ts";

type Count = (count: number) => string;
type Name = (name: string) => string;
type Pair = (first: string, second: string) => string;

export interface BriefWords {
  title: string;
  intro: string;
  introInternal: string;
  needsYou: string;
  nothingNeedsYou: string;
  yourDay: string;
  noMoreMeetings: string;
  importantEmails: string;
  routines: string;
  open: string;
  join: string;
  openInGmail: string;
  openInOutlook: string;
  draftReply: Name;
  dismiss: Name;
  waitingOnReply: string;
  important: string;
  noSender: string;
  noSubject: string;
  more: Count;
  waitingMany: string;
  waitingCount: Count;
  summary: { needs: Count; meetings: Count; emails: Count; routines: Count; ideas: Count; nothing: string };
  finished: string;
  failed: Name;
  missed: Name;
  didNotFinish: string;
  signedOut: Name;
  signInAgain: string;
  usageLimit: string;
  outOfCredit: string;
  ownAccount: string;
  reconnecting: Name;
  unreachable: string;
  chooseAnother: string;
  asked: Name;
  aBot: string;
  overlap: Pair;
  both: Pair;
  couldNotRead: Name;
  reconnect: Name;
  tryAgainSoon: string;
  unsorted: string;
  unsortedNote: Name;
  openPage: string;
  unpreparedMeetings: string;
  unpreparedNote: Name;
  isAsking: Name;
  ideas: string;
  noticedAcross: Count;
}

const en: BriefWords = {
  title: "Your brief",
  intro: "I keep an eye on your calendar and email and put what needs you here, once a day and when you come back. Tell me to stop, or what to watch for.",
  introInternal: "What waits for you and what your routines did. For email and calendar, connect them in Apps → My connections. Pause the routine to stop.",
  needsYou: "Needs you",
  nothingNeedsYou: "Nothing needs you right now.",
  yourDay: "Your day",
  noMoreMeetings: "No more meetings today.",
  importantEmails: "Important emails",
  routines: "Routines",
  open: "Open",
  join: "Join",
  openInGmail: "Open in Gmail",
  openInOutlook: "Open in Outlook",
  draftReply: (who) => `Draft a reply to ${who}`,
  dismiss: (who) => `Dismiss ${who}'s email`,
  waitingOnReply: "Waiting on your reply",
  important: "Important",
  noSender: "(no sender)",
  noSubject: "(no subject)",
  more: (n) => `and ${n} more`,
  waitingMany: "More new emails than one check reads; I'll sort the rest next.",
  waitingCount: (n) => `${n} more new email${n === 1 ? "" : "s"} since you were away; I'll sort them next.`,
  summary: {
    needs: (n) => `${n} ${n === 1 ? "needs" : "need"} you`,
    meetings: (n) => `${n} meeting${n === 1 ? "" : "s"}`,
    emails: (n) => `${n} important email${n === 1 ? "" : "s"}`,
    routines: (n) => `${n} routine result${n === 1 ? "" : "s"}`,
    ideas: (n) => `${n} idea${n === 1 ? "" : "s"}`,
    nothing: "nothing needs you right now",
  },
  finished: "Finished",
  failed: (name) => `${name} failed`,
  missed: (name) => `${name} was missed`,
  didNotFinish: "It did not finish",
  signedOut: (engine) => `${engine} is signed out`,
  signInAgain: "Sign in again in Settings, Model providers.",
  usageLimit: "An AI reached its usage limit",
  outOfCredit: "The trial credit can't run this",
  ownAccount: "Sign in with your own AI account, or add a key.",
  reconnecting: (app) => `${app} needs reconnecting`,
  unreachable: "A bot couldn't reach its computer",
  chooseAnother: "Open it to choose another place.",
  asked: (bot) => `${bot} asked you`,
  aBot: "A bot",
  overlap: (a, b) => `${a} and ${b} overlap`,
  both: (a, b) => `${a} and ${b}`,
  couldNotRead: (app) => `Couldn't read ${app}`,
  reconnect: (app) => `Reconnect ${app} in Connected apps.`,
  tryAgainSoon: "I'll try again soon.",
  unsorted: "I didn't sort email or prepare meetings",
  unsortedNote: (name) => `That needs a Claude model as ${name}'s AI. Your day, reminders and clashes still show here.`,
  openPage: "Open page",
  unpreparedMeetings: "I didn't prepare meetings",
  unpreparedNote: (name) => `That needs a Claude model as ${name}'s AI. Your email is still sorted, and your day, reminders and clashes show here.`,
  isAsking: (bot) => `${bot} is asking you`,
  ideas: "Ideas",
  noticedAcross: (n) => `Noticed across ${n} chats`,
};

const ptBr: BriefWords = {
  title: "Seu resumo",
  intro: "Fico de olho na sua agenda e no seu e-mail e coloco aqui o que precisa da sua atenção, uma vez por dia e quando você volta. Peça para eu parar ou diga o que observar.",
  introInternal: "O que espera por você e o que suas rotinas fizeram. Para e-mail e agenda, conecte em Apps → Minhas conexões. Para parar, pause a rotina.",
  needsYou: "Precisa da sua atenção",
  nothingNeedsYou: "Nada precisa da sua atenção agora.",
  yourDay: "Seu dia",
  noMoreMeetings: "Não há mais reuniões hoje.",
  importantEmails: "E-mails importantes",
  routines: "Rotinas",
  open: "Abrir",
  join: "Participar",
  openInGmail: "Abrir no Gmail",
  openInOutlook: "Abrir no Outlook",
  draftReply: (who) => `Criar rascunho de resposta para ${who}`,
  dismiss: (who) => `Dispensar o e-mail de ${who}`,
  waitingOnReply: "Aguardando sua resposta",
  important: "Importante",
  noSender: "(sem remetente)",
  noSubject: "(sem assunto)",
  more: (n) => `e mais ${n}`,
  waitingMany: "Há mais e-mails novos do que consigo ler em uma só verificação. Vou organizar o restante na próxima.",
  waitingCount: (n) => (n === 1
    ? `Chegou mais ${n} e-mail novo enquanto você estava fora. Vou organizar na próxima verificação.`
    : `Chegaram mais ${n} e-mails novos enquanto você estava fora. Vou organizar na próxima verificação.`),
  summary: {
    needs: (n) => `${n} ${n === 1 ? "precisa" : "precisam"} de você`,
    meetings: (n) => `${n} ${n === 1 ? "reunião" : "reuniões"}`,
    emails: (n) => `${n} ${n === 1 ? "e-mail importante" : "e-mails importantes"}`,
    routines: (n) => `${n} ${n === 1 ? "resultado de rotina" : "resultados de rotina"}`,
    ideas: (n) => `${n} ${n === 1 ? "ideia" : "ideias"}`,
    nothing: "nada precisa de você agora",
  },
  finished: "Concluída",
  failed: (name) => `${name} falhou`,
  missed: (name) => `${name} não foi executada`,
  didNotFinish: "Não terminou",
  signedOut: (engine) => `Sessão encerrada em ${engine}`,
  signInAgain: "Faça login novamente em Configurações → Provedores de modelos.",
  usageLimit: "Uma IA atingiu o limite de uso",
  outOfCredit: "O crédito de teste não cobre isso",
  ownAccount: "Entre com sua própria conta de IA ou adicione uma chave.",
  reconnecting: (app) => `É preciso reconectar ${app}`,
  unreachable: "Um bot não conseguiu acessar o computador dele",
  chooseAnother: "Abra-o para escolher outro local.",
  asked: (bot) => `${bot} tem uma pergunta para você`,
  aBot: "Um bot",
  overlap: (a, b) => `Conflito de horário entre ${a} e ${b}`,
  both: (a, b) => `${a} e ${b}`,
  couldNotRead: (app) => `Não foi possível ler os dados do ${app}`,
  reconnect: (app) => `Reconecte ${app} em Apps conectados.`,
  tryAgainSoon: "Vou tentar novamente em breve.",
  unsorted: "Não organizei os e-mails nem preparei as reuniões",
  unsortedNote: (name) => `Para isso, a IA de ${name} precisa ser um modelo Claude. Seu dia, os lembretes e os conflitos de horário continuam aparecendo aqui.`,
  openPage: "Abrir página",
  unpreparedMeetings: "Não preparei as reuniões",
  unpreparedNote: (name) => `Para isso, a IA de ${name} precisa ser um modelo Claude. Seus e-mails continuam organizados, e a agenda do dia, os lembretes e os conflitos de horário aparecem aqui.`,
  isAsking: (bot) => `${bot} está perguntando a você`,
  ideas: "Ideias",
  noticedAcross: (n) => `Conversas em que isso foi percebido: ${n}`,
};

const WORDS = { en, "pt-br": ptBr };

export const ENGLISH_BRIEF: BriefWords = en;
export const briefWords = (language: string | undefined): BriefWords => byLanguage(WORDS, language);