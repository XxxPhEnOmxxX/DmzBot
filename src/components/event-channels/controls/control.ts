import type { ChannelDepartment, ChannelGroup } from "../../../../shared/event-channel-view";
import { useState } from "react";

import type { CatalogField, ChannelCatalog, FlowNode, FlowProblem } from "../../../../shared/event-channel";
import type { ChannelContent, ChannelEdit } from "../../../../shared/event-channel-edits";

/** What a control may need to know besides its own value. */
export interface StepForm {
  catalog: ChannelCatalog;
  content: ChannelContent;
  node: FlowNode;
  /** Those this person sees. `personal`: it belongs to one person, so no channel may use it. */
  bots: readonly { id: string; name: string; personal?: boolean }[];
  teams: readonly ChannelDepartment[];
  /** The groups this person may put in a channel, and those the channel already names. */
  groups: readonly ChannelGroup[];
  problems: readonly FlowProblem[];
  onEdit: (...edits: ChannelEdit[]) => void;
}

export interface ControlProps {
  form: StepForm;
  field: CatalogField;
  /** Where the option is in the step, dotted, as a problem names it. */
  path: string;
  label: string;
  value: unknown;
  /** Undefined takes the option away. What else changes with it goes along, to be undone together. */
  onChange: (value: unknown, ...more: ChannelEdit[]) => void;
  /** For what is typed: the id of the words on what is wrong. */
  describedBy?: string;
}

export const INVALID = Symbol("invalid");
const same = (one: unknown, other: unknown) => JSON.stringify(one ?? null) === JSON.stringify(other ?? null);

/** Text that stands for a value: what is typed stays as typed, half-written or not, until the value changes from elsewhere. */
export function useTyped(value: unknown, onChange: (value: unknown) => void, write: (value: unknown) => string, read: (text: string) => unknown) {
  const [typed, setTyped] = useState({ text: write(value), stands: value });
  const now = same(typed.stands, value) ? typed.text : write(value), invalid = now.trim() !== "" && read(now) === INVALID;
  return {
    text: now, invalid,
    type(text: string, as = read) {
      const next = text.trim() === "" ? undefined : as(text);
      setTyped({ text, stands: next === INVALID ? value : next });
      if (next !== INVALID && !same(next, value)) onChange(next);
    },
  };
}
