export type UpdateSource =
  | { kind: "none" }
  | { kind: "github"; owner: string; repo: string }
  | { kind: "url"; url: string };
export declare const UPDATE_SOURCE: UpdateSource;
