/** Some demand changed: the boards are read again (`GET /api/demands/mine`, `/api/bots/:id/demands`, `/api/org/units/:id/demands`). Says no more, since each reader has a view of their own. */
export interface DemandsFrame { kind: "demands" }
