/** What GET /api/automations/:id/activity answers (server/routes/automation-activity.ts), as the screen reads it. */
export interface FollowUpEvent {
  at: number;
  /** A code the screen translates, like `reason`. */
  type: string;
  cls?: string;
  tool?: string;
  source?: string;
  reason?: string;
  count: number;
}

/** A run its author's lists do not show, with what it answered. */
export interface FollowUpResult {
  id: string;
  at: number;
  status: string;
  answer?: string;
}

export interface FollowUpPending {
  id: string;
  cls: string;
  tool: string;
  target?: string;
  reason: string;
  at: number;
  expiresAt: number;
  mine: boolean;
  /** A public page that waits (ADR 0026), for the responsible alone. */
  page?: { pageId: string; requestId: string };
}
