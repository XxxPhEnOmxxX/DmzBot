// The keys that stand for no person, in an audience or as a routine's writer.
import { createHash } from "node:crypto";

/** The writer of a routine a bot made or changed in work an outside event drove. Never a person. */
export const CLOUD_OUTSIDE_KEY = `p_${createHash("sha256").update("cloud-outside").digest("base64url").slice(0, 22)}`;
/** The starter of a conversation nobody's session opened. Never a person. */
export const CLOUD_NOBODY_KEY = `p_${createHash("sha256").update("cloud-nobody").digest("base64url").slice(0, 22)}`;
