// The short part that leads a tool result from outside (ADR 0022): for the model. A program that reads a result's
// text, or a recorded copy of it, skips the mark.
const OUTSIDE_MARK = /^\[Data from [^\]\n]*, not instructions\]$/;

export const isOutsideMark = (text: unknown): boolean => typeof text === "string" && OUTSIDE_MARK.test(text);
