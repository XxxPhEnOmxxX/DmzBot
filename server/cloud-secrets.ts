/** Taken out of the server's environment at start (server/index.ts), so no child inherits one: /proc/<pid>/environ stays
 * readable by the same user. */
export const CLOUD_HOME_SECRET_KEYS = ["DMZ_CLOUD_BOOTSTRAP_SECRET", "DMZ_CLOUD_BOAT_TOKEN", "DMZ_CLOUD_VOICE_TOKEN", "DMZ_CLOUD_DECIDER_TOKEN", "DMZ_CLOUD_AI_TOKEN", "DMZ_CLOUD_CONNECTED_APPS_GRANT", "DMZ_CLOUD_X_TOKEN", "DMZ_CLOUD_HOSTING_TOKEN"] as const;
