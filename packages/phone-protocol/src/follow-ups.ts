/** How a bot asks again when the person who owes the next step does not answer (`WireBot.followUps`). */
export interface FollowUps {
  /** Questions in all, the first one included. 0: it never asks. */
  max: number;
  /** Days to wait after each question before the next one or, after the last, before it stops; the last number repeats. */
  days: number[];
}
