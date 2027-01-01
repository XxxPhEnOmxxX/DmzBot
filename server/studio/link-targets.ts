// Where a line pulled from a node may land (2026-12-27-88). It decides nothing of its own: each destination is the
// preview of the link to it, so what lights up is what the apply takes. Security invariant: only nodes of the person's
// own reading go out, and a refusal's words name nobody.
import { nodeId, type StudioNode } from "../../shared/studio.ts";
import type { StudioLinkEnd, StudioLinkTarget } from "../../shared/studio-link-targets.ts";
import { serverLine } from "../server-lines.ts";
import { StudioRefusal, type StudioOperations } from "./apply.ts";
import type { StudioViewer } from "./structure.ts";

export interface LinkTargetsDeps {
  nodes(viewer: StudioViewer): Promise<readonly StudioNode[]>;
  /** The person whose own agent the bot is: the map never offers it, the person stands for it. */
  personalOwner(botId: string): string | null;
  personId(key: string): string;
  preview: StudioOperations["preview"];
  language?(person: string): string | undefined;
}

export function createLinkTargets({ nodes, personalOwner, personId, preview, language }: LinkTargetsDeps) {
  const idOf = (node: string) => node.slice(node.indexOf(":") + 1);

  /** Null when `from` is not a node of this reading that a line leaves. */
  return async (viewer: StudioViewer, from: string): Promise<StudioLinkTarget[] | null> => {
    const read = await nodes(viewer), source = read.find((node) => node.id === from);
    if (!source || (source.kind !== "unit" && source.kind !== "bot" && source.kind !== "person")) return null;
    const asks: StudioLinkEnd = source.kind === "unit" ? { kind: "group", id: idOf(from) }
      : source.kind === "person" ? { kind: "person", id: personId(idOf(from)) } : { kind: "bot", id: idOf(from) };
    const found: StudioLinkTarget[] = [];
    const own = from === nodeId("person", viewer.person);
    const refusal = async (operation: StudioLinkTarget["operation"] & object): Promise<StudioRefusal | null> => {
      try {
        await preview(viewer, [operation]);
        return null;
      } catch (error) {
        if (!(error instanceof StudioRefusal)) throw error;
        return error;
      }
    };
    for (const node of read) {
      if (node.id === from) continue;
      const to = node.kind === "unit" && source.kind === "unit" ? { kind: "group" as const, id: idOf(node.id) }
        : node.kind === "bot" && personalOwner(idOf(node.id)) === null ? { kind: "bot" as const, id: idOf(node.id) }
        : node.kind === "person" && source.kind !== "unit" ? { kind: "person" as const, id: personId(idOf(node.id)) } : null;
      if (!to) continue;
      // Asked as the administration's first: the permission alone does not stand for answering for a group.
      const plain = { op: "create_agent_link" as const, from: asks, to }, administered = { ...plain, administration: true as const };
      if (!(await refusal(administered))) found.push({ node: node.id, allowed: true, operation: administered, ...(own && to.kind === "person" ? { mayAsk: true as const } : {}) });
      // A person is reached on the map by the administration alone, and is not shown to who it is not open to.
      else if (to.kind !== "person") {
        const refused = await refusal(plain);
        found.push(refused ? { node: node.id, allowed: false, reason: serverLine(language?.(viewer.person), refused.line, refused.params) } : { node: node.id, allowed: true, operation: plain });
      }
    }
    return found;
  };
}
