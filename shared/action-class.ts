/** What a call does to the world, for the gates and the automation mandate (ADR 0021). Reading has no class. */
export type ActionClass = "send-pay" | "write" | "delete" | "grant-access";
