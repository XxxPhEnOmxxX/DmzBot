/** The structure of the organisation as one person may see it: what `GET /api/studio` answers (2026-12-27-85). */
import { z } from "zod";

import type { ChannelPhrase } from "./channel-request.ts";

/** What the reader may do on a node, an item or a link; `reason` is a code, set when they may not. A help for the
 * screen: the operation asks again. */
export interface StudioAction { op: string; allowed: boolean; reason?: string }

/** Each thing once. `kind` is open: a client shows one it does not know as a plain node. */
export interface StudioNode {
  id: string;
  kind: string;
  name: string;
  state?: string;
  /** Why it is in that state, as a code. */
  why?: string;
  /** What it is missing, as codes (`StudioWarning`), for who manages the group. */
  warnings?: string[];
  /** The reader sees the bot and not what it has. */
  items?: "withheld";
  /** How many connections a bot is missing and waits for, for who configures it (2026-12-27-89). */
  asks?: number;
  /** What a bot has, when its items did not come because its branch was not asked for: by family, each one's name, with
   * the end of its id where that is another (`studioItemId`). */
  has?: Record<string, (string | [name: string, key: string])[]>;
  /** The same of a person (2026-12-27-90): only how many of each family, and nothing where there is none. Names would make
   * the reading grow with the people times their channels. */
  counts?: Record<string, number>;
  can: StudioAction[];
}

/** The id of an item, the same with its branch open or closed. */
export const studioItemId = (holder: string, family: string, key: string): string => `${holder}/${family}/${key}`;

/** Where a node shows in the tree; one node may have several. */
export interface StudioPlace { node: string; parent: string; role?: string; side?: "left" | "right"; order?: number }

/** Granted reaches a bot by its groups, routed by a flow that hands it work, assigned is the bot's alone. */
export type StudioMeaning = "granted" | "routed" | "assigned";
/** "blocked" is an inherited one the bot itself leaves out. `from` is the node it came from, only for who may know it. */
export interface StudioOrigin { kind: "own" | "inherited" | "blocked"; from?: string }

/** One rule of a flow: a field, an operator and what else that operator takes. */
export interface StudioRule { field: string; is: string; [option: string]: unknown }
/** What an event must be to go by a line: every rule of any one of the ways. "all": any event. "many": more ways than are
 * listed. */
export type StudioFilter = StudioRule[][] | "all" | "many";

/** What a node or a link has. */
export interface StudioItem {
  id: string;
  /** The id of a node or of a link. */
  holder: string;
  family: string;
  name: string;
  state?: string;
  meaning: StudioMeaning;
  origin: StudioOrigin;
  /** Of an "event-filter". */
  filter?: StudioFilter;
  can: StudioAction[];
}

/** A line of permission outside the tree. `administration`: an agent link made by who administers (ADR 0038). */
export interface StudioLink { id: string; from: string; to: string; kind: string; state: string; administration?: true; can: StudioAction[] }

export interface StudioView {
  /** Digest of what this reader gets; also the ETag. */
  version: string;
  /** The company's node. */
  root: string;
  nodes: StudioNode[];
  places: StudioPlace[];
  items: StudioItem[];
  links: StudioLink[];
  /** The families that could not be read: missing, not empty. */
  unavailable: string[];
}

/** What a group lacks: "no-bots", "no-coordinator", and "no-resource" when its bots have no way to a person. Open: a client
 * passes over one it does not know. */
/** `bot`: the one it is about, when it is about one. */
export interface StudioWarning { code: string; group: string; bot?: string }

/** One line of what a move gives or takes. */
export interface StudioImpactLine { family: string; meaning: StudioMeaning; text: string }

/** What operations would do: `POST /api/studio/preview`, and what a 409 of `/apply` carries. */
export interface StudioPreview {
  /** Digest of what is shown here; sent back to `/apply`, it is the yes to it. */
  mark: string;
  /** Whether it waits for a yes. */
  confirm: boolean;
  lines: string[];
  /** What an entry channel's own card says of it, as keys for the screen to translate; part of what the yes is to. */
  phrases?: ChannelPhrase[];
  /** The texts a change of a group's context or defaults replaces and puts. */
  shown: string[];
  gains: StudioImpactLine[];
  losses: StudioImpactLine[];
  /** Something else changes that the reader may not read about. */
  hidden: boolean;
  /** That what is the bot's own goes with it. */
  stays?: string;
  /** What the change leaves missing, said in `lines` too; it stops nothing. */
  warnings?: StudioWarning[];
  undoable: boolean;
}

/** `change` is what `/api/studio/changes/:id/undo` takes; null when it was already so. */
/** `notice`: what it opened besides, to be shown with the change, or what is left for the person to do, found only once it was
 * done. */
export interface StudioApplied { change: string | null; undoable: boolean; notice?: string }

/** The company's node: there is one, so it has no id. */
export const STUDIO_ROOT = "company";

export const nodeId = (kind: string, id = ""): string => (kind === STUDIO_ROOT ? STUDIO_ROOT : `${kind}:${id}`);

export function parseNodeId(text: string): { kind: string; id: string } | null {
  if (text === STUDIO_ROOT) return { kind: STUDIO_ROOT, id: "" };
  const found = /^([a-z][a-z-]*):(.+)$/s.exec(text);
  return found ? { kind: found[1]!, id: found[2]! } : null;
}

const id = z.string().min(1);
const can = z.array(z.object({ op: id, allowed: z.boolean(), reason: z.string().optional() }));

export const studioViewSchema: z.ZodType<StudioView> = z.object({
  version: z.string(),
  root: id,
  nodes: z.array(z.object({ id, kind: id, name: z.string(), state: z.string().optional(), why: z.string().optional(), warnings: z.array(z.string()).optional(), items: z.literal("withheld").optional(),
    has: z.record(z.string(), z.array(z.union([z.string(), z.tuple([z.string(), z.string()])]))).optional(), counts: z.record(z.string(), z.number().int().positive()).optional(), can })),
  places: z.array(z.object({ node: id, parent: id, role: z.string().optional(), side: z.enum(["left", "right"]).optional(), order: z.number().int().optional() })),
  items: z.array(z.object({
    id, holder: id, family: id, name: z.string(), state: z.string().optional(),
    meaning: z.enum(["granted", "routed", "assigned"]),
    origin: z.object({ kind: z.enum(["own", "inherited", "blocked"]), from: z.string().optional() }),
    filter: z.union([z.enum(["all", "many"]), z.array(z.array(z.looseObject({ field: z.string(), is: z.string() })))]).optional(),
    can,
  })),
  links: z.array(z.object({ id, from: id, to: id, kind: id, state: z.string(), administration: z.literal(true).optional(), can })),
  unavailable: z.array(z.string()),
});
