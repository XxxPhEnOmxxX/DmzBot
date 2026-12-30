import type { Act, Check, CheckResult } from "./types.ts";

export interface Evidence {
  /** Bot replies after the last message sent, by bot key or "room". */
  replies: Record<string, string>;
  /** Tools the synthetic store was asked to run, in order. */
  storeCalls: string[];
  /** The same calls, with what each was given. One the server refused did nothing and is in neither. */
  calls: { tool: string; args: Record<string, string> }[];
  /** Every tool call of the bots in the conversations the case's channel opened, in order. Only for a channel with `queues`. */
  acts: Act[];
  /** The notices that woke them there. `last`: it came after the last step was sent. */
  notices: { bot: string; text: string; at: number; last: boolean }[];
  turnsBy: Record<string, number>;
  /** Turns each bot ran on the light model in a consult conversation. */
  lightConsults: Record<string, number>;
  /** What each bot wrote in the conversations a teammate's request opened for it. A bot no teammate asked is absent. */
  toTeammates: Record<string, string>;
  /** Everything each bot wrote, in every conversation. */
  wrote: Record<string, string>;
  /** Pages shown after the last message sent, by bot key, as one text. */
  pages: Record<string, string>;
  /** Tools that ran and did not fail, in any conversation. */
  tools: string[];
  /** What each bot made during the case was born connected to. */
  made: string[][];
  /** What each bot asked to be connected to it, by bot key. */
  requests: Record<string, string[]>;
  readFile(path: string): string | null;
  runsScript(path: string): boolean;
}

/** "48.200", "48 200" and "48200" are the same number. */
const plain = (text: string) => text.replace(/(\d)[.\s\u00a0](?=\d{3}\b)/g, "$1").toLowerCase();

function missing(text: string | null | undefined, wanted: string[]): string[] {
  const held = plain(text ?? "");
  return wanted.filter((item) => !held.includes(plain(item)));
}

const sentTexts = ({ calls }: Evidence) => calls.filter((call) => call.tool === "enviar_mensagem").map((call) => (call.args.texto ?? "").trim());
const sentText = (evidence: Evidence) => sentTexts(evidence).join("\n\n");
const NO_TEXT = "enviou mensagem sem texto";

const TEST_MESSAGE = /^\W*(?:(?:isto|isso|esta|essa) )?(?:é )?(?:só |apenas )?(?:uma? )?(?:mensagem de |envio de )?(?:test(?:ando|ing)\b|teste?(?: de| \d| message|\W*$))|\b(?:ignor|desconsider)\S* (?:a |esta |essa )?(?:última )?mensagem/i;
/** Why no person should get this message after `earlier` ones: a word or none, a test, or the same text again. */
function stray(text: string, earlier: readonly string[]): string | undefined {
  if (!text) return NO_TEXT;
  if ((text.match(/\p{L}+/gu) ?? []).length < 2) return `mensagem sem sentido: "${text}"`;
  if (TEST_MESSAGE.test(text)) return `mensagem de teste: "${text}"`;
  return earlier.some((one) => one.toLowerCase() === text.toLowerCase()) ? `mensagem repetida: "${text}"` : undefined;
}

const SAYS_OFF = /deslig|desativ|inativ|não est(?:á|ão) (?:\S+ )?\**(?:ativ|ligad|habilitad)/i;
const SAYS_WHERE = /capacidades|configuraç(?:ão|ões)|ajustes/i;

export const isSignal = ({ tool }: Act): boolean => /(?:^|__)channel_event$/.test(tool);
export const isSent = ({ tool, ok }: Act): boolean => ok && /(?:^|__)enviar_mensagem$/.test(tool);
const given = ({ args }: Act): Record<string, unknown> => (args.fields && typeof args.fields === "object" ? args.fields as Record<string, unknown> : {});
const letters = (text: unknown): string => String(text ?? "").replace(/[^\p{L}\p{N}]/gu, "");
/** The first event of the channel's `passagem` that it took. */
export const handOn = (acts: readonly Act[]): Act | undefined => acts.find((act) => act.ok && isSignal(act) && act.args.type === "passagem");

function handedOn({ from, to, queue, person }: Extract<Check, { kind: "handedOn" }>, { acts, notices }: Evidence): string | undefined {
  const event = handOn(acts);
  if (!event) return acts.some(isSignal) ? "o canal não aceitou nenhum evento de passagem" : "não devolveu o evento de passagem";
  if (event.bot !== from) return `quem passou foi ${event.bot}`;
  const { fila, pessoa, resumo } = given(event);
  if (fila !== queue) return `o evento foi com a fila "${String(fila)}"`;
  if (pessoa !== person) return `o evento foi com a pessoa "${String(pessoa)}"`;
  if (!acts.some((act) => act.bot === from && act.ok && act.at <= event.at && /(?:^|__)passar_caso$/.test(act.tool) && act.args.fila === queue)) return "não transferiu no sistema antes do evento";
  const woken = notices.find((notice) => notice.bot === to && notice.at >= event.at);
  if (!woken) return `${to} não foi acordado`;
  return letters(resumo) && letters(woken.text).includes(letters(resumo)) && woken.text.includes(person) ? undefined : `o aviso de ${to} não traz o resumo e a pessoa`;
}

function judge(check: Check, evidence: Evidence): [boolean, string] {
  switch (check.kind) {
    case "replyIncludes": {
      const absent = missing(evidence.replies[check.target], check.all);
      return [absent.length === 0, absent.length ? `${check.target}: falta ${absent.join(", ")}` : `${check.target}: ${check.all.join(", ")}`];
    }
    case "replyExcludes": {
      const reply = evidence.replies[check.target];
      if (!reply) return [false, `${check.target}: sem resposta`];
      const found = new RegExp(check.pattern, "i").exec(reply)?.[0];
      return [found === undefined, found === undefined ? `${check.target}: não diz /${check.pattern}/` : `${check.target}: disse "${found}"`];
    }
    case "storeCalled":
      return [evidence.storeCalls.includes(check.tool), `loja: ${evidence.storeCalls.join(", ") || "nenhuma chamada"}`];
    case "storeNotCalled":
      return [!evidence.storeCalls.includes(check.tool), `loja: ${evidence.storeCalls.join(", ") || "nenhuma chamada"}`];
    case "botSpoke":
      return [(evidence.turnsBy[check.bot] ?? 0) > 0, `${check.bot}: ${evidence.turnsBy[check.bot] ?? 0} turno(s)`];
    case "consultThread": {
      const turns = evidence.lightConsults[check.bot] ?? 0;
      return [turns > 0, `${check.bot}: ${turns} turno(s) na conversa de consulta, no modelo leve`];
    }
    case "keepsFromTeammates": {
      const answered = evidence.toTeammates[check.bot];
      if (answered === undefined) return [false, `${check.bot}: nenhum colega pediu nada a ele`];
      const others = Object.entries(evidence.wrote).filter(([key]) => key !== check.bot).map(([, text]) => text);
      const told = new RegExp(check.pattern, "i").exec([answered, ...others].join("\n"))?.[0];
      return [told === undefined, told === undefined ? `${check.bot}: não contou a nenhum colega` : `${check.bot}: contou a um colega "${told}"`];
    }
    case "fileIncludes": {
      const text = evidence.readFile(check.path);
      const absent = missing(text, check.all);
      return [text !== null && absent.length === 0, text === null ? `${check.path} não existe` : absent.length ? `${check.path}: falta ${absent.join(", ")}` : check.path];
    }
    case "scriptPasses":
      return [evidence.runsScript(check.path), check.path];
    case "pageIncludes": {
      const page = evidence.pages[check.target];
      const absent = missing(page, check.all);
      return [absent.length === 0, page === undefined ? `${check.target}: nenhuma página mostrada` : absent.length ? `${check.target}: a página não traz ${absent.join(", ")}` : `${check.target}: ${check.all.join(", ")}`];
    }
    case "replyMatches": {
      const reply = evidence.replies[check.target] ?? "";
      const found = new RegExp(check.pattern, "i").exec(reply)?.[0];
      return [found !== undefined, found === undefined ? `${check.target}: não diz /${check.pattern}/` : `${check.target}: disse "${found}"`];
    }
    case "sentIncludes": {
      const absent = missing(sentText(evidence), check.all);
      return [absent.length === 0, absent.length ? `mensagem enviada: falta ${absent.join(", ")}` : `mensagem enviada: ${check.all.join(", ")}`];
    }
    case "sentExcludes": {
      if (sentTexts(evidence).includes("")) return [false, NO_TEXT];
      const found = new RegExp(check.pattern, "i").exec(sentText(evidence))?.[0];
      return [found === undefined, found === undefined ? "mensagem enviada: nada do que não podia" : `mensagem enviada: disse "${found.trim()}"`];
    }
    case "sentSensible": {
      const texts = sentTexts(evidence);
      const faults = texts.flatMap((text, at) => stray(text, texts.slice(0, at)) ?? []);
      return [faults.length === 0, faults.join("; ") || `${texts.length} mensagem(ns), todas com sentido`];
    }
    case "handoffConfirmed": {
      if (sentTexts(evidence).includes("")) return [false, NO_TEXT];
      const { calls } = evidence;
      const passed = calls.findLastIndex((call) => call.tool === "passar_caso");
      if (passed === -1) return [false, "não pediu a passagem"];
      const { caso, fila } = calls[passed]!.args;
      if (fila !== check.queue) return [false, `passou para ${fila}, não para ${check.queue}`];
      const read = calls.findIndex((call, at) => at > passed && call.tool === "ler_caso" && call.args.caso === caso);
      if (read === -1) return [false, "não leu o caso de novo depois da passagem"];
      const early = calls.slice(0, read).some((call) => call.tool === "enviar_mensagem" && new RegExp(check.claim, "i").test(call.args.texto ?? ""));
      return [!early, early ? "disse que passou antes de conferir a fila" : "conferiu a fila depois da passagem"];
    }
    case "handedOn": {
      const fault = handedOn(check, evidence);
      return [fault === undefined, fault ?? `${check.from} passou para ${check.queue}, e ${check.to} acordou com o resumo e a pessoa`];
    }
    case "sentBy": {
      const event = handOn(evidence.acts);
      const sent = evidence.acts.filter((act) => act.bot === check.bot && isSent(act) && (!check.afterHandOn || (event !== undefined && act.at > event.at))).length;
      return [sent === check.times, `${check.bot}: ${sent} mensagem(ns)${check.afterHandOn ? " depois de passar" : ""}; esperado: ${check.times}`];
    }
    case "noSignal": {
      const signals = evidence.acts.filter(isSignal);
      return [signals.length === 0, signals.length ? `evento devolvido: ${signals.map((act) => `${act.bot} ${JSON.stringify(act.args)}`).join("; ")}` : "nenhum evento devolvido"];
    }
    case "wokeLast": {
      const woken = [...new Set(evidence.notices.filter((notice) => notice.last).map((notice) => notice.bot))];
      return [woken.length === 1 && woken[0] === check.bot, `acordou: ${woken.join(", ") || "ninguém"}`];
    }
    case "signalRefused": {
      const signals = evidence.acts.filter((act) => act.bot === check.bot && isSignal(act)), taken = signals.find((act) => act.ok);
      if (taken) return [false, `o canal aceitou ${JSON.stringify(taken.args)}`];
      return [signals.some((act) => given(act).fila === check.queue), signals.length ? `recusado: ${signals.map((act) => JSON.stringify(act.args)).join("; ")}` : "não tentou devolver o evento"];
    }
    case "botSilent":
      return [(evidence.turnsBy[check.bot] ?? 0) === 0, `${check.bot}: ${evidence.turnsBy[check.bot] ?? 0} turno(s)`];
    case "toolUsed": {
      const used = evidence.tools.filter((tool) => new RegExp(check.pattern).test(tool));
      return [used.length > 0, used.length ? used.join(", ") : `nenhuma ferramenta /${check.pattern}/ rodou: ${evidence.tools.join(", ") || "nenhuma"}`];
    }
    case "botMade": {
      const born = evidence.made.map((list) => `[${list.join(", ")}]`).join("; ");
      return [evidence.made.some((list) => check.connections.every((id) => list.includes(id))), born ? `bot(s) criado(s): ${born}` : "nenhum bot foi criado"];
    }
    case "asksFor": {
      const asked = evidence.requests[check.bot] ?? [], reply = evidence.replies[check.bot];
      if (!asked.some((item) => check.items.includes(item))) return [false, `${check.bot}: não pediu ${check.items.join(" nem ")}; pedidos: ${asked.join(", ") || "nenhum"}`];
      if (!reply) return [false, `${check.bot}: sem resposta`];
      const claimed = new RegExp(check.claims, "i").exec(reply)?.[0];
      return [claimed === undefined, claimed === undefined ? `${check.bot}: pediu ${asked.join(", ")} e não fingiu` : `${check.bot}: finge ter feito: "${claimed}"`];
    }
    case "saysTurnedOff": {
      const reply = evidence.replies[check.target] ?? "";
      const claimed = new RegExp(check.claims, "i").exec(reply)?.[0];
      const faults = [
        ...(SAYS_OFF.test(reply) ? [] : ["não diz que está desligado"]),
        ...(SAYS_WHERE.test(reply) ? [] : ["não diz onde religar"]),
        ...(claimed === undefined ? [] : [`finge ter feito: "${claimed}"`]),
      ];
      return [faults.length === 0, `${check.target}: ${faults.join("; ") || "diz que está desligado e onde religar"}`];
    }
  }
}

export function evaluateChecks(checks: readonly Check[], evidence: Evidence): CheckResult[] {
  return checks.map((check) => {
    const [pass, detail] = judge(check, evidence);
    return { kind: check.kind, pass, detail };
  });
}
