import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { FAKE_TOKEN, GOOD_CODE, fakeSetupToken } from "../testing/fake-setup-token.ts";
import { ClaudeSetupToken, printedToken, setupTokenLink } from "./claude-setup-token.ts";

let dir: string, cli: string, seen: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-setup-token-test-"));
  ({ cli, seen } = fakeSetupToken(dir));
  vi.stubEnv("LANG", "C.UTF-8");
  vi.stubEnv("DMZ_PLANTED_SECRET", "never");
});
afterEach(() => { vi.unstubAllEnvs(); removeTempDir(dir); });
const given = () => JSON.parse(readFileSync(seen, "utf8")) as { pid: number; home: string; configDir: string; env: string[] };
const running = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe.runIf(process.platform === "linux")("claude setup-token run by the server", () => {
  it("shows the link, takes the code and answers with the whole token, leaving nothing behind", async () => {
    const flows = new ClaudeSetupToken();
    const started = await flows.start("claude", "s1", cli);
    expect(started.authorizationUrl).toBe(`https://claude.ai/oauth/authorize?code=true&client_id=fixture&state=${"x".repeat(200)}`);
    expect(flows.status("claude", "s1", started.flowId!)).toEqual(started);
    expect(await flows.complete("claude", "s1", started.flowId!, ` ${GOOD_CODE}\n`)).toBe(FAKE_TOKEN);
    const { home, configDir, env, pid } = given();
    expect(configDir).toBe(home);
    expect(home).not.toBe(process.env.HOME);
    expect(env).not.toContain("DMZ_PLANTED_SECRET");
    await vi.waitFor(() => { expect(existsSync(home)).toBe(false); expect(running(pid)).toBe(false); }, { timeout: 5_000 });
    expect(() => flows.status("claude", "s1", started.flowId!)).toThrow("no longer open");
  });

  it("says a refused code was refused, without repeating it", async () => {
    const flows = new ClaudeSetupToken(), { flowId } = await flows.start("claude", "s1", cli);
    const error = await flows.complete("claude", "s1", flowId!, "WRONGCODE-1234#x").catch((cause: unknown) => cause);
    expect(error).toMatchObject({ errorKey: "serverError.claudeToken.refused", reason: "refused" });
    expect(String(error)).not.toContain("WRONGCODE");
  });

  it("keeps the sign-in open after something that is not a code", async () => {
    const flows = new ClaudeSetupToken(), { flowId } = await flows.start("claude", "s1", cli);
    await expect(flows.complete("claude", "s1", flowId!, "123456")).rejects.toMatchObject({ reason: "wrong_code", status: 400 });
    expect(await flows.complete("claude", "s1", flowId!, GOOD_CODE)).toBe(FAKE_TOKEN);
  });

  it("belongs to the session that began it", async () => {
    const flows = new ClaudeSetupToken(), { flowId } = await flows.start("claude", "s1", cli);
    expect(() => flows.status("claude", "s2", flowId!)).toThrow();
    await expect(flows.complete("claude", "s2", flowId!, GOOD_CODE)).rejects.toThrow();
    await expect(flows.start("claude", "s2", cli)).rejects.toMatchObject({ errorKey: "serverError.claudeToken.busy" });
    flows.cancel("claude", "s2", flowId!);
    expect(flows.status("claude", "s1", flowId!).phase).toBe("waiting");
    const again = await flows.start("claude", "s1", cli);
    expect(again.flowId).not.toBe(flowId);
    flows.cancel("claude", "s1", again.flowId!);
  });

  it("stops the command on cancel and when its time runs out", async () => {
    const flows = new ClaudeSetupToken(), { flowId } = await flows.start("claude", "s1", cli), first = given();
    flows.cancel("claude", "s1", flowId!);
    await vi.waitFor(() => { expect(running(first.pid)).toBe(false); expect(existsSync(first.home)).toBe(false); }, { timeout: 5_000 });
    const short = new ClaudeSetupToken({ life: 2_500 }), late = await short.start("claude", "s1", cli), second = given();
    await vi.waitFor(() => expect(() => short.status("claude", "s1", late.flowId!)).toThrow(), { timeout: 5_000 });
    await vi.waitFor(() => expect(running(second.pid)).toBe(false), { timeout: 5_000 });
  });

  it.each(["evil", "silent"])("never shows a link that is not Claude's, and gives up in time (%s)", async (mode) => {
    vi.stubEnv("LANG", mode);
    await expect(new ClaudeSetupToken({ start: 1_500 }).start("claude", "s1", cli)).rejects.toMatchObject({ errorKey: "serverError.claudeToken.noLink" });
  });

  it("says when Claude Code is not installed", async () => {
    await expect(new ClaudeSetupToken().start("claude", "s1", join(dir, "absent"))).rejects.toMatchObject({ errorKey: "serverError.claudeToken.notInstalled" });
  });
});

it("waits for the end of the link and of the token", () => {
  expect(setupTokenLink("https://claude.ai/oauth/authorize?code=tr")).toBeNull();
  expect(setupTokenLink("see https://claude.ai/login \u001b]8;;https://claude.ai/oauth/authorize?a=1\u0007")).toBe("https://claude.ai/oauth/authorize?a=1");
  expect(printedToken(FAKE_TOKEN)).toBeNull();
  expect(printedToken(`x ${FAKE_TOKEN}\u001b[39m`)).toBe(FAKE_TOKEN);
});
