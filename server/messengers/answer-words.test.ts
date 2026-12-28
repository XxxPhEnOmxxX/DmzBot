import { describe, expect, it } from "vitest";

import { formatQuestionAnswers } from "../../shared/ask-question.ts";
import type { OptionCardData } from "../../shared/wire.ts";
import { readAnswer, simpleAsk, type Simple } from "./answer-words.ts";

const card = (more: Partial<OptionCardData>): OptionCardData => ({ title: "t", subtitle: "", options: [], requestId: "r", ...more });
const approval = (more: Partial<OptionCardData> = {}) => card({ requestType: "permission", tool: "Bash", subtitle: "npm test", options: ["Allow", "Deny"], ...more });
const question = (options: string[], more: object = {}, on: Partial<OptionCardData> = {}) =>
  card({ requestType: "question", questionRequest: { version: 1, questions: [{ question: "Which day?", options: options.map((label) => ({ label })), ...more }] }, ...on });
const said = (ask: Simple | null, text: string, more: object = {}) => readAnswer(ask!, { text, forwarded: false, ...more });
const picked = (ask: Simple | null, text: string) => { const found = said(ask, text); return found && "message" in found ? /A: (.*)$/s.exec(found.message)?.[1] ?? found.message : found; };

describe("what is asked simply", () => {
  it("is one question of up to ten short options, or a yes or no to a permission of the engine", () => {
    expect(simpleAsk(approval())).toEqual({ is: "approval", asks: "npm test", options: [] });
    expect(simpleAsk(question(["Mon", "Tue"]))).toMatchObject({ is: "question", asks: "Which day?", options: ["Mon", "Tue"] });
    expect(simpleAsk(question(Array.from({ length: 10 }, (_, n) => `d${n}`)))).not.toBeNull();
    expect(simpleAsk(card({ requestType: "question", subtitle: "Which day?", options: ["Mon"] }))).toMatchObject({ asks: "Which day?", options: ["Mon"] });
  });

  it("says what an option means, where the bot explained it", () => {
    const ask = simpleAsk(card({ requestType: "question", questionRequest: { version: 1, questions: [{ question: "Which?", options: [{ label: "A", description: "keeps the copy" }, { label: "B" }] }] } }));
    expect(ask!.asks).toBe("Which?\n\n- A: keeps the copy\n- B");
  });

  it("is not a set of questions, several picks, long or many options, or a long text", () => {
    const two = question(["a"]).questionRequest!.questions[0]!;
    for (const one of [
      card({ requestType: "question", questionRequest: { version: 1, questions: [two, two] } }), question(["a", "b"], { multiSelect: true }),
      question(Array.from({ length: 11 }, (_, n) => `d${n}`)), question(["x".repeat(61)]), question(["a"], { question: "q".repeat(1_001) }), approval({ subtitle: "c".repeat(1_001) }), approval({ subtitle: " " }),
    ]) expect(simpleAsk(one)).toBeNull();
  });

  it("is never what has content to review, or changes something of the server's: those are read on the web", () => {
    const fields = ["skillRequest", "skillBatch", "routineRequest", "profileRequest", "modelRequest", "teamSetupRequest", "mcpRequest", "channelRequest", "quotaSwitch", "lendingLift", "orgRequest",
      "webhookRequest", "appTriggerRequest", "mandateRequest", "takeRequest", "pendingRequest", "heldAction", "outboundRequest", "teamMemoryRequest"];
    for (const field of fields) for (const base of [approval(), card({ tool: "x", options: ["Yes", "Deny"] })]) expect(simpleAsk({ ...base, [field]: {} } as OptionCardData), field).toBeNull();
    // A card of a kind not known here is one of the server's own, which has no request type.
    expect(simpleAsk(card({ tool: "something_new", options: ["Yes", "Deny"] }))).toBeNull();
    expect(simpleAsk(approval({ approvalScope: "local-computer" }))).toBeNull();
    expect(simpleAsk(approval({ yourComputer: {} }))).toBeNull();
  });

  it("is over once the card is", () => {
    for (const end of [{ answered: "allow" }, { dismissed: true }, { expired: true }]) expect(simpleAsk(approval(end))).toBeNull();
  });
});

describe("a yes or no", () => {
  it("is read in the usual words, in Portuguese and English, or by its number or button", () => {
    for (const yes of ["sim", "Sim.", "SIM!", "pode", "pode sim", "yes", "Yes please", "ok", "okay", "sure", "claro", "go ahead", "1", "1.", "👍"]) expect(said(simpleAsk(approval()), yes), yes).toEqual({ behavior: "allow" });
    for (const no of ["não", "nao", "Não, obrigado", "no", "No.", "nope", "cancela", "deny", "2", "2)", "👎"]) expect(said(simpleAsk(approval()), no), no).toEqual({ behavior: "deny" });
    expect(readAnswer(simpleAsk(approval())!, { text: "whatever the service shows", choice: "Sim", forwarded: false })).toEqual({ behavior: "allow" });
  });

  it("with anything else in it is a message, and approves nothing", () => {
    for (const text of ["sim, mas troca o prazo", "yes but change the date", "ok, e o prazo?", "pode ser que não", "no idea what that is", "stop by the office later", "sure thing, who asked?", "simples", "3", "", "sim\nmas espera"]) expect(said(simpleAsk(approval()), text), text).toBeNull();
  });

  it("is not read in what was forwarded or came with a file", () => {
    expect(said(simpleAsk(approval()), "sim", { forwarded: true })).toBeNull();
    expect(said(simpleAsk(approval()), "sim", { media: [{ ref: "x", kind: "image" }] })).toBeNull();
  });
});

describe("a choice", () => {
  const days = simpleAsk(question(["Segunda-feira", "Terça-feira"]));
  it("is read by its number, its text or its button, whatever the accents and the case", () => {
    for (const text of ["2", "2.", " terça-feira ", "TERCA-FEIRA!", "opção 2", "option 2"]) expect(picked(days, text), text).toBe("Terça-feira");
    expect(readAnswer(days!, { choice: "Segunda-feira", forwarded: false })).toMatchObject({ behavior: "answer", message: expect.stringContaining("A: Segunda-feira") });
  });

  it("is given to the engine as the card of the web gives it", () => {
    expect(said(days, "1")).toEqual({ behavior: "answer", message: formatQuestionAnswers(question(["x"]).questionRequest!.questions, [["Segunda-feira"]]) });
    expect(said(simpleAsk(card({ requestType: "question", subtitle: "Which day?", options: ["Mon"] })), "mon")).toEqual({ behavior: "answer", message: "Mon" });
  });

  it("takes a yes or no for the one option that says so", () => {
    const ask = simpleAsk(question(["Sim, apagar", "Não, manter"]));
    expect([picked(ask, "sim"), picked(ask, "no")]).toEqual(["Sim, apagar", "Não, manter"]);
  });

  it("that could be two is none", () => {
    expect(picked(simpleAsk(question(["Sim, hoje", "Sim, amanhã"])), "sim")).toBeNull();
    expect(picked(simpleAsk(question(["avó", "avo"])), "avo")).toBeNull();
    expect(picked(simpleAsk(question(["2", "1"])), "2"), "the label and the number point at different ones").toBeNull();
    expect(picked(simpleAsk(question(["1", "2"])), "2")).toBe("2");
  });

  it("not on the list is a message", () => {
    for (const text of ["quarta", "3", "0", "segunda-feira, mas à tarde"]) expect(picked(days, text), text).toBeNull();
  });
});

it("a question with no options takes the words as they are", () => {
  const ask = simpleAsk(question([]));
  expect(picked(ask, "  Next Friday, after lunch ")).toBe("Next Friday, after lunch");
  expect(picked(ask, " ")).toBeNull();
  expect(picked(ask, "x".repeat(2_001))).toBeNull();
});
