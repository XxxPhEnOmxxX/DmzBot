// The line of one thing a group was asked, with the bot that gives it out or, when it is no person's, with the bot that
// got it (ADR 0034, 0036). Security invariant: its origin is one whose conversation nobody reads but an operator of the
// bot, on record, and each has a line of its own, so nothing of one reaches the turn of another.
import { createHash } from "node:crypto";

import type { Demand } from "../../shared/demands.ts";
import type { Line, NamedKey } from "../work-lines/lines.ts";

const LEADS = "demands:give-out", HAS = "demands";
const key = (bot: string, source: string, { id, label }: Pick<Demand, "id" | "label">): NamedKey =>
  ({ bot, origin: "group", source, ref: createHash("sha256").update(`demand:${id}`).digest("base64url"), ...(label ? { label } : {}) });

export const groupWorkKey = (bot: string, demand: Pick<Demand, "id" | "label">): NamedKey => key(bot, HAS, demand);
export const giveOutKey = (leader: string, demand: Pick<Demand, "id" | "label">): NamedKey => key(leader, LEADS, demand);
/** A conversation in which a leader only says who does it. */
export const givesOut = (line: Pick<Line, "origin" | "source"> | null | undefined): boolean => line?.origin === "group" && line.source === LEADS;
