// What of a card may be asked and answered in a messenger, and when a message is its answer (spec, section 10). Pure.
// Security invariants: only an engine's own permission and a question of one part are asked here, by what they are and
// never by what they are not, so a new kind of card stays on the web; and an answer with anything else in it is none.
import { portugueseConsent } from "../../shared/call-consent.ts";
import { formatQuestionAnswers, MAX_CUSTOM_ANSWER, type AskQuestion } from "../../shared/ask-question.ts";
import { liveCardKind } from "../../shared/live-approval.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import type { ReceivedMessage } from "./intake.ts";

export type Simple = { asks: string; options: string[] } & ({ is: "approval" } | { is: "question"; questions?: AskQuestion[] });
export type Answer = { behavior: "allow" | "deny" } | { behavior: "answer"; message: string };

const MOST_OPTIONS = 10, OPTION_LENGTH = 60;
/** Above it a message of its own would be split, and nobody approves what they have to put together. */
const LENGTH = 1_000;

/** What a card of an engine has. Any other field is content to read or something of the server's. */
const OF_AN_ENGINE: ReadonlySet<string> = new Set([
  "title", "subtitle", "summaryCode", "summaryParams", "options", "requestType", "requestId", "tool", "held", "heldCode", "allowKey", "allowSession", "commandAllowlist",
  "questionRequest", "answered", "answeredText", "answeredBy", "dismissed", "expired", "stopped", "fixedOptions", "groupRequest", "startRequest",
]);

/** Null: it is answered on the web alone. */
export function simpleAsk(card: OptionCardData | undefined): Simple | null {
  const kind = liveCardKind(card);
  if (!card || !kind || Object.entries(card).some(([field, value]) => value !== undefined && !OF_AN_ENGINE.has(field))) return null;
  if (card.requestType === "permission") {
    const asks = card.subtitle.trim();
    return kind === "approval" && !card.questionRequest && asks && asks.length <= LENGTH ? { is: "approval", asks, options: [] } : null;
  }
  if (card.requestType !== "question") return null;
  const questions = card.questionRequest?.questions, only: AskQuestion | undefined = questions ? questions[0] : { question: card.subtitle, options: card.options.map((label) => ({ label })) };
  if (!only || (questions && questions.length !== 1) || only.multiSelect) return null;
  const options = only.options.map(({ label }) => label), meant = only.options.some((option) => "description" in option && option.description);
  const asks = [only.question.trim(), ...(meant ? [only.options.map((option) => `- ${option.label}${"description" in option && option.description ? `: ${option.description}` : ""}`).join("\n")] : [])].join("\n\n");
  if (!only.question.trim() || asks.length > LENGTH || options.length > MOST_OPTIONS || options.some((label) => label.length > OPTION_LENGTH)) return null;
  return { is: "question", asks, options, ...(questions ? { questions } : {}) };
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim().replace(/[\s.!)]+$/, "");
const YES = /^(?:(?:yes|yeah|yep|yup)(?:,? please)?|ok|okay|sure|go ahead|do it|allow|approve|approved|claro|👍\p{EMod}?)$/u;
const NO = /^(?:no(?:,? thanks|,? thank you)?|nope|deny|denied|cancel|never|don'?t|👎\p{EMod}?)$/u;
const consent = (text: string): "allow" | "deny" | null => (YES.test(plain(text)) ? "allow" : NO.test(plain(text)) ? "deny" : portugueseConsent(text));
/** An option's yes or no is how it begins. */
const opens = (label: string): "allow" | "deny" | null => consent(/^[\p{L}\p{M}']+/u.exec(label.trim())?.[0] ?? "");
const numberIn = (text: string) => /^(?:(?:opcao|option|numero|number) )?(\d{1,2})$/.exec(plain(text))?.[1];

/** Null when it is not an answer, or could be two. */
export function readAnswer(ask: Simple, message: Pick<ReceivedMessage, "text" | "choice" | "forwarded" | "media">): Answer | null {
  const said = (message.choice ?? message.text ?? "").trim();
  if (!said || message.forwarded || message.media?.length) return null;
  const number = numberIn(said);
  if (ask.is === "approval") {
    const behavior = number === "1" ? "allow" : number === "2" ? "deny" : consent(said);
    return behavior && { behavior };
  }
  const given = (answer: string): Answer => ({ behavior: "answer", message: ask.questions ? formatQuestionAnswers(ask.questions, [[answer]]) : answer });
  if (!ask.options.length) return said.length <= MAX_CUSTOM_ANSWER ? given(said) : null;
  const found = new Set(ask.options.filter((label) => plain(label) === plain(said)));
  const numbered = number === undefined ? undefined : ask.options[Number(number) - 1];
  if (numbered !== undefined) found.add(numbered);
  if (!found.size) {
    const wish = consent(said);
    if (wish) for (const label of ask.options) if (opens(label) === wish) found.add(label);
  }
  const [one] = found;
  return found.size === 1 ? given(one!) : null;
}
