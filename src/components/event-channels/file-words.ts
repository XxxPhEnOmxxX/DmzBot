// What the export and the import say of a flow that is not on the board: its steps, and what is wrong with it.
import type { ChannelCatalog, FlowDocument, FlowProblem } from "../../../shared/event-channel";
import { nodeById } from "@/lib/flow-links";
import { optionName, problemText, stepName } from "@/lib/flow-words";
import { api } from "@/state/store";

export interface FileWords { step: (id: string) => string; option: (id: string, option: string) => string }

/** Without the catalog, which only names things, a step goes by the name a person gave it or its id. */
export async function fileWords(flow: FlowDocument): Promise<FileWords> {
  const catalog = await api<ChannelCatalog>("/api/event-channels/catalog").catch(() => null), node = (id: string) => nodeById(flow, id);
  return {
    step: (id) => { const one = node(id); return one ? (catalog ? stepName(catalog, flow, one) : one.name || id) : id; },
    option: (id, option) => { const one = node(id); return catalog && one ? optionName(catalog, one, option) : option; },
  };
}

export const problemLine = (problem: FlowProblem, words: FileWords | null): string =>
  problem.node === undefined || !words ? problemText(problem) : `${words.step(problem.node)}: ${problemText(problem)}`;
