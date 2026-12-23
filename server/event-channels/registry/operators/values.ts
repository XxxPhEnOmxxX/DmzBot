import { z } from "zod";

import type { OperatorEntry } from "../contract.ts";

const scalar = z.union([z.string().max(500), z.number(), z.boolean()]);

export const oneValue = {
  options: () => ({ value: scalar }), form: [{ name: "value", control: "text" }], approval: { value: "guard" },
  constants: (options) => [options.value],
} satisfies Partial<OperatorEntry>;

export const manyValues = {
  options: () => ({ value: z.array(scalar).min(1).max(100) }), form: [{ name: "value", control: "texts" }], approval: { value: "guard" },
  constants: (options) => options.value as unknown[],
} satisfies Partial<OperatorEntry>;
