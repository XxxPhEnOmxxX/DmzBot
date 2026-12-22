/** Joining the room never starts audio automatically. */
export type CalendarCallSchedule =
  | { type: "once"; at: number }
  | { type: "daily"; time: string; weekdays: number[] };

export type CalendarCallAttachmentKind = "file" | "image";

export interface CalendarCallAttachment {
  id: string;
  name: string;
  path: string;
  size: number;
  kind: CalendarCallAttachmentKind;
}

export interface CalendarCall {
  id: string;
  name: string;
  description: string;
  botIds: string[];
  schedule: CalendarCallSchedule;
  durationMinutes: number;
  attachments: CalendarCallAttachment[];
  roomId?: string;
  nextRunAt: number | null;
  createdAt: number;
  updatedAt: number;
  /** The person does not read all its bots: the server sent when it is and nothing else, and it can only be deleted. */
  timeOnly?: true;
}

/** A call as the list answers it, filled in when it came by its time alone. A repeating one is drawn from `since`: when
 * it was made is not known. */
export function listedCall(call: CalendarCall | Pick<CalendarCall, "id" | "schedule">, since: number): CalendarCall {
  if ("botIds" in call) return call;
  return { ...call, name: "", description: "", botIds: [], durationMinutes: 30, attachments: [], nextRunAt: null, createdAt: since, updatedAt: since, timeOnly: true };
}

export interface CalendarCallInput {
  name: string;
  description?: string;
  botIds: string[];
  schedule: CalendarCallSchedule;
  durationMinutes?: number;
  attachments?: CalendarCallAttachment[];
}

export type CalendarCallPatch = Partial<CalendarCallInput>;
