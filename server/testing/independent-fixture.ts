// Shared by the server-mode proofs of a bot's independent conversations (2026-12-18-02).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { expect } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";

export type Session = Awaited<ReturnType<typeof launchVerificationServer>>;

/** A server-mode fixture whose fake Claude holds every turn open (until `<model>.gate` exists) and dumps each launch by model. */
export async function launchGated(extra: Record<string, string> = {}): Promise<Session> {
  const gated = (config: Record<string, any>, dataDir: string) => {
    const wrapper = join(dataDir, "gated-claude.mjs");
    const fake = pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href;
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      'import { join } from "node:path";',
      'const at = process.argv.indexOf("--model");',
      'const model = (at < 0 ? "probe" : process.argv[at + 1]).replace(/[^\\w-]/g, "_");',
      'process.env.FAKE_CLAUDE_MODE = "slow";',
      'process.env.DMZ_FIXTURE_CWD = process.cwd();',
      `process.env.FAKE_CLAUDE_SLOW_FINISH_GATE = join(${JSON.stringify(dataDir)}, model + ".gate");`,
      `process.env.FAKE_CLAUDE_DUMP = join(${JSON.stringify(dataDir)}, model + ".json");`,
      `await import(${JSON.stringify(fake)});`,
    ].join("\n"), { mode: 0o700 });
    config.instances.claude.config.cli = wrapper;
  };
  return launchVerificationServer({ ...process.env, DMZ_TEST_APPROVAL_CLOCK: "1", ...extra },
    undefined, undefined, undefined, undefined, [], undefined, undefined, gated, { serverMode: true });
}

/** The owner's request, which must succeed. */
export async function ok(api: NonNullable<Session["api"]>, method: string, path: string, body?: unknown): Promise<any> {
  const answer = await api(method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}

export const claudeModels = async (session: Session): Promise<string[]> => (await ok(session.api!, "GET", "/api/instances"))
  .instances.find((instance: any) => instance.instanceId === "claude").models.options.map((model: any) => model.id);

const slug = (model: string) => model.replace(/[^\w-]/g, "_");
/** The file a model's fake engine reads (`gate`) or writes (`json`), in the fixture's data folder. */
export const modelFile = (session: Session, model: string, extension: "gate" | "json") => join(session.info.dataDir, `${slug(model)}.${extension}`);

/** What the fake engine recorded when it launched for `model`. */
export const launched = async (session: Session, model: string) => {
  const file = modelFile(session, model, "json");
  await expect.poll(() => existsSync(file), { timeout: 20_000 }).toBe(true);
  return JSON.parse(readFileSync(file, "utf8"));
};

/** Lets the held turn of `model` end; `word` is "finish" or "fail". */
export const release = (session: Session, model: string, word = "finish") => writeFileSync(modelFile(session, model, "gate"), word);

/** Asks the bot's permission socket for `model`, as its engine would; returns the answers it hears back. */
export async function ask(session: Session, sockets: Socket[], model: string, id: string, input: Record<string, unknown> = { command: "ls -la ./dist" }) {
  const socket = connect((await launched(session, model)).askSocket);
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
  const answers: any[] = [];
  createInterface({ input: socket }).on("line", (line) => answers.push(JSON.parse(line)));
  socket.write(`${JSON.stringify({ t: "ask", id, kind: "permission", tool: "Bash", input })}\n`);
  return answers;
}

/** A call with the capability token of a launched turn (the agents bridge). Never log the token. */
export async function internal(session: Session, token: string, method: string, path: string, body?: unknown) {
  const response = await fetch(`${session.info.url}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() as any };
}
