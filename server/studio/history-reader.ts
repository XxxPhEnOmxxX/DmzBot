// Who is reading the history, from what their screen shows them now (2026-12-27-88): the nodes, lines and items of the
// Studio's own reading, so the history never says more than it.
import type { StudioHistory } from "../../shared/studio-history.ts";
import type { StudioView } from "../../shared/studio.ts";
import { personKeyOf } from "../person-key.ts";
import { may } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";
import type { Changes } from "./changes.ts";
import { createHistory, type HistoryReader } from "./history.ts";
import type { StudioViewer } from "./structure.ts";

export interface StudioHistoryDeps {
  changes: Pick<Changes, "page" | "find">;
  view(viewer: StudioViewer): Promise<StudioView>;
  /** The groups of the person's reading of the structure, with whether they manage each. */
  groups(person: string): readonly { id: string; manages: boolean }[];
  /** Whether the link is over: no screen shows one that is. */
  linkEnded(id: string): boolean;
  gone(node: string): boolean;
  personName(key: string): string | null;
  personId(key: string): string;
  language?(person: string): string | undefined;
}

const TRIGGER = /\/channel-trigger\/(.+)$/;

export function createStudioHistory({ changes, view, groups, linkEnded, gone, personName, personId, language }: StudioHistoryDeps) {
  const history = createHistory({
    changes, gone, personName: (id) => personName(personKeyOf(id)),
    say: (reader) => (key, params) => serverLine(language?.(reader.spokenTo ?? personKeyOf(reader.id)), key, params),
  });
  /** `spokenTo`: whose language the lines are in, when not the viewer's. */
  return async (viewer: StudioViewer, ask: { node?: string; before?: string; ids?: readonly string[] }, spokenTo?: string): Promise<StudioHistory> => {
    const read = await view(viewer);
    const seen = new Map<string, string>(read.nodes.map((node) => [node.id, node.name]));
    for (const link of read.links) seen.set(link.id, "");
    for (const item of read.items) {
      const [, trigger] = TRIGGER.exec(item.id) ?? [];
      if (trigger) seen.set(`channel-trigger:${trigger}`, item.name);
    }
    const reader: HistoryReader = {
      id: personId(viewer.person), ...(spokenTo ? { spokenTo } : {}), may: (permission) => may(viewer.auth, permission), seen,
      manages: new Set(groups(viewer.person).flatMap((one) => (one.manages ? [one.id] : []))),
      link: (id) => (seen.has(`link:${id}`) ? "seen" : linkEnded(id) ? "ended" : "hidden"),
    };
    return history.read(reader, ask);
  };
}
