// The desktop shell's API that this server takes (ADR 0005 §1.8; 2026-12-12-09, Q230): the public descriptor of server
// mode says it, and the shell reads it before it opens the server (step 6b.1 of 2026-12-14-26). Below `min`, the shell
// asks the person to download the app again; below `minSecure`, to update it. Whole numbers, never the server's version
// (B3). The only place these numbers are set.

export interface ShellApi {
  /** The oldest shell API this server works with. */
  min: number;
  /** The oldest shell API this server takes without a security update. */
  minSecure: number;
}

export const SHELL_API: Readonly<ShellApi> = Object.freeze({ min: 1, minSecure: 1 });
