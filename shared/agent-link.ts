// A link between agents (ADR 0023): who may ask whom, for what, with what and until when. Both ends are a kind and an id, inside this installation (ADR 0029).
import { z } from "zod";

export const LINK_GROUP_SCOPES = ["people", "bots-coordinator", "bots-all"] as const;
export type LinkGroupScope = (typeof LINK_GROUP_SCOPES)[number];

const endId = z.string().min(1);
export const linkEndSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["bot", "person"]), id: endId }).strict(),
  z.object({ kind: z.literal("group"), id: endId, scope: z.enum(LINK_GROUP_SCOPES) }).strict(),
]);
export type LinkEnd = z.infer<typeof linkEndSchema>;

export const LINK_ABILITIES = ["ask", "work", "notify"] as const;
export type LinkAbility = (typeof LINK_ABILITIES)[number];

/** Named as in the automation mandate (ADR 0021). Giving access is never released by a link. */
export const RELEASABLE_CLASSES = ["send-pay", "write", "delete"] as const;

/** Each one is copied for every turn that answers the link, so their number is bounded. `path` never leaves the server. */
export const MAX_RELEASED_FILES = 10;
const releasedFileSchema = z.object({ name: z.string().min(1).max(255), path: z.string().min(1).max(4_096) }).strict();

/** What the owner of who answers lets it use, beyond the bot's common knowledge. `files` are that owner's files;
 * `recipients` are the only addresses a released write may name. */
const releasedSchema = z
  .object({ sources: z.array(z.string().min(1)).optional(), classes: z.array(z.enum(RELEASABLE_CLASSES)).optional(), recipients: z.array(z.string().min(1)).max(10).optional(), files: z.array(releasedFileSchema).max(MAX_RELEASED_FILES).optional() })
  .strict()
  .transform(({ sources, classes, recipients, files }) => ({ ...(sources?.length ? { sources } : {}), ...(classes?.length ? { classes } : {}), ...(recipients?.length ? { recipients } : {}), ...(files?.length ? { files } : {}) }));
export type Released = z.infer<typeof releasedSchema>;

export const linkTermsSchema = z
  .object({
    can: z.array(z.enum(LINK_ABILITIES)).min(1),
    /** "requester": with what who asks already may. "granted": with what was released here (Q780). */
    mode: z.enum(["requester", "granted"]).default("requester"),
    released: releasedSchema.default({}),
    maxRounds: z.number().int().positive().nullable().default(null),
    expiresAt: z.number().int().nullable().default(null),
  })
  .strict()
  .refine((terms) => terms.mode === "granted" || Object.keys(terms.released).length === 0);
export type LinkTerms = z.output<typeof linkTermsSchema>;
export type LinkTermsInput = z.input<typeof linkTermsSchema>;

/** Who may combine links between two people's agents, or two groups (Q779). */
export type LinkPolicy = "owners" | "admin" | "nobody";

export interface AgentLink extends LinkTerms {
  id: string;
  /** Shared by the two links of "each for the other". */
  pairId: string | null;
  from: LinkEnd;
  to: LinkEnd;
  state: "pending" | "active" | "ended";
  requestedBy: string;
  grantedBy: string | null;
  grantedAt: number | null;
  adminBy: string | null;
  adminAt: number | null;
  /** "agreed": by its two sides. "administration": made by an administrator for an end that is not theirs (ADR 0038). */
  origin: "agreed" | "administration";
  /** The administrator who made it. Security: never who reads it. */
  madeBy: string | null;
  /** Whose the conversation that answers a link of the administration is. */
  readerId: string | null;
  fromPausedBy: string | null;
  toPausedBy: string | null;
  endedBy: string | null;
  endedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

/** Whose the conversation that answers the link is, and who reads all of it. Security invariant (ADR 0038): of a link of the
 * administration, only the reader it names, and nobody when it names none; never who made it or approved it. */
export const linkReader = (link: Pick<AgentLink, "origin" | "readerId" | "grantedBy">): string | null => (link.origin === "agreed" ? link.grantedBy : link.readerId);

/** How a link stands now: what is stored, seen against today's people, bots, setting and clock. */
export type LinkStanding =
  | { status: "active" | "expired" | "ended" }
  | { status: "pending"; reason: "awaiting-grant" | "awaiting-admin" }
  | { status: "paused"; reason: "policy" | "paused" | "no-coordinator" | "no-group" | "grantor" | "personal" };
