export type AnalyticsTarget = { token: string; host: string } | null;

/** Where this build sends usage events from its pages. null: nowhere, and posthog-js never loads. */
export const ANALYTICS_TARGET: AnalyticsTarget = null;
