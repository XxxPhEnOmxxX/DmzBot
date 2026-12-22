import type { Check, CheckResult } from "./types.ts";

export interface Evidence {
  /** Bot replies after the last message sent, by bot key or "room". */
  replies: Record<string, string>;
  /** Tools the synthetic store was asked to run, in order. */
  storeCalls: string[];
  turnsBy: Record<string, number>;
  /** Turns each bot ran on the light model in a consult conversation. */
  lightConsults: Record<string, number>;
  readFile(path: string): string | null;
  runsScript(path: string): boolean;
}

/** "48.200", "48 200" and "48200" are the same number. */
const plain = (text: string) => text.replace(/(\d)[.\s\u00a0](?=\d{3}\b)/g, "$1").toLowerCase();

function missing(text: string | null | undefined, wanted: string[]): string[] {
  const held = plain(text ?? "");
  return wanted.filter((item) => !held.includes(plain(item)));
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
    case "fileIncludes": {
      const text = evidence.readFile(check.path);
      const absent = missing(text, check.all);
      return [text !== null && absent.length === 0, text === null ? `${check.path} não existe` : absent.length ? `${check.path}: falta ${absent.join(", ")}` : check.path];
    }
    case "scriptPasses":
      return [evidence.runsScript(check.path), check.path];
  }
}

export function evaluateChecks(checks: readonly Check[], evidence: Evidence): CheckResult[] {
  return checks.map((check) => {
    const [pass, detail] = judge(check, evidence);
    return { kind: check.kind, pass, detail };
  });
}
