export type UpdateSource =
  | { kind: "none" }
  | { kind: "github"; owner: string; repo: string }
  | { kind: "url"; url: string };

/** Where this server looks for its own updates. "none": updates are installed by hand. */
export const UPDATE_SOURCE: UpdateSource = Object.freeze({ kind: "none" });
