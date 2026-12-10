export type AnalyticsTarget = { token: string; host: string } | null;

/** Where this server sends its daily check-in. null: nowhere, and no check-in id is made. */
export const ANALYTICS_TARGET: AnalyticsTarget = null;
