// The checks of the admin scope that remain in server/ (ADR 0010): each file with its count and why it stays. A route that
// asks for a permission uses `may(auth, permission)`; the count only goes down. A new check, or a file that gains one,
// fails here until it is either converted or listed with its reason.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SERVER = join(import.meta.dirname, "..", "..", "server");
const REMAINING: ReadonlyArray<readonly [string, number, string]> = [
  ["server/cli-pairing.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/cloud-owner.ts", 2, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/helper-followup.ts", 1, "the place's own DmzBot, which only local mode has; a server person never takes it"],
  ["server/index.ts", 10, "a key or command as the owner: 2026-12-13-05 (2); Cloud owner and move-in: 2026-12-13-06 (6); a team login card: 2026-12-13-12 (1); the whole form of a stream frame, in local mode and for who holds every administrative permission, conversations filtered apart (1)"],
  ["server/live-access.ts", 1, "the Codex Live call is loopback-only (desktop)"],
  ["server/own-home.ts", 2, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/person-key.ts", 1, "the paired devices of a server of one person's own, for lent computers: only local mode has them"],
  ["server/sessions.ts", 3, "a personal Cloud's admin-only sessions: 2026-12-13-06 (1); the paired devices of the session file, which only local mode keeps (2)"],
  ["server/headless/client.ts", 1, "loopback or paired-device branch of local mode; a server-mode person never takes it"],
  ["server/headless/commands.ts", 1, "loopback or paired-device branch of local mode; a server-mode person never takes it"],
  ["server/headless/connect.ts", 1, "loopback or paired-device branch of local mode; a server-mode person never takes it"],
  ["server/headless/login.ts", 1, "loopback or paired-device branch of local mode; a server-mode person never takes it"],
  ["server/headless/token.ts", 1, "loopback or paired-device branch of local mode; a server-mode person never takes it"],
  ["server/host/brief.ts", 1, "who dismisses a line of the morning brief, a routine of the place: 2026-12-13-10"],
  ["server/host/first-hour-host.ts", 1, "a personal Cloud's first hour: 2026-12-13-06"],
  ["server/host/person-names.ts", 1, "the label of a paired device, which only local mode seeds: server mode closes pairing and names people by their account"],
  ["server/host/phones.ts", 5, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/app-settings.ts", 2, "the owner's own window (desktop), not a server-mode route"],
  ["server/routes/bot-messages.ts", 2, "who reviews a card as the owner: 2026-12-13-05 (1); whose connections the DmzBot follow-up offers: 2026-12-13-12 (1)"],
  ["server/routes/bot-patch.ts", 1, "paired device (companion) branch of local mode"],
  ["server/routes/cli-login.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/cloud-sync.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/conversation-share.ts", 1, "sharing a conversation, a Team Cloud's alone: 2026-12-13-06"],
  ["server/routes/email-sign-in.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/github-sign-in.ts", 1, "signs in the owner's own GitHub; a person's own connections are 2026-12-13-12"],
  ["server/routes/local-apps.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/pair-extension.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/routines.ts", 3, "whose routine it is and who started a run: 2026-12-13-10"],
  ["server/routes/share-computer.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/shared-computers.ts", 2, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/team-owners.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/team-phone.ts", 1, "a route the table closes in server mode (pairing, Cloud, phones, desktop): only local mode runs it"],
  ["server/routes/threads.ts", 1, "the owner opening a file outside the bot's folders: 2026-12-13-05"],
];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "testing" ? [] : sources(path);
    return entry.name.endsWith(".ts") && !entry.name.includes(".test.") ? [path] : [];
  });
}

describe("checks of the admin scope", () => {
  it("only go down, and each remaining one has its reason", () => {
    const found: Record<string, number> = {};
    for (const file of sources(SERVER)) {
      const name = relative(join(SERVER, ".."), file).split(sep).join("/");
      if (name === "server/request-auth.ts") continue;
      const n = (readFileSync(file, "utf8").match(/scopes\.includes\("admin"\)|ownerOrAdmin\(/g) ?? []).length;
      if (n) found[name] = n;
    }
    const allowed = Object.fromEntries(REMAINING.map(([file, count]) => [file, count]));
    const grew = Object.entries(found).filter(([file, n]) => n > (allowed[file] ?? 0)).map(([file, n]) => `${file}: ${n} > ${allowed[file] ?? 0}`);
    expect(grew).toEqual([]);
    const shrunk = Object.entries(allowed).filter(([file, n]) => (found[file] ?? 0) < n).map(([file, n]) => `${file}: lower ${n} to ${found[file] ?? 0}`);
    expect(shrunk, "lower the count in REMAINING").toEqual([]);
    expect(REMAINING.every(([, , why]) => why.length > 10)).toBe(true);
  });
});
