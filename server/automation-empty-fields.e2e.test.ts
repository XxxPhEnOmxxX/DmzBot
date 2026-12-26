// An automation saved with a blank field is the sender's mistake (400, saying what is missing), never a server error.
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("answers 400 to a routine, webhook or app trigger with a blank name or instructions, on create and on change", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, { scripted: true }, []);
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fixtureFetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, fixture.auth!);
    return { status: response.status, body: await response.json() as any };
  };
  try {
    const botId = (await api("POST", "/api/bots", { name: "Courier" })).body.bot.id as string;
    const routine = { name: "Morning", prompt: "Say good morning.", botId, schedule: { type: "daily", time: "09:00" } };
    const made = await api("POST", "/api/routines", routine);
    expect(made.status).toBe(201);
    const seen: Record<string, number> = {};
    const bad = async (label: string, method: string, path: string, body: unknown) => {
      const { status, body: answer } = await api(method, path, body);
      seen[label] = status;
      expect.soft(typeof answer.error === "string" && answer.error.length > 0, `${label} says why`).toBe(true);
    };
    for (const [field, value] of [["name", ""], ["name", "   "], ["prompt", ""], ["botId", ""]] as const) {
      await bad(`routine create ${field}=${JSON.stringify(value)}`, "POST", "/api/routines", { ...routine, [field]: value });
      await bad(`routine change ${field}=${JSON.stringify(value)}`, "PATCH", `/api/routines/${made.body.routine.id}`, { [field]: value });
    }
    const ended = { type: "interval", everyMinutes: 60, endsAt: Date.now() - 60_000 };
    await bad("routine create ended interval", "POST", "/api/routines", { ...routine, schedule: ended });
    await bad("routine change ended interval", "PATCH", `/api/routines/${made.body.routine.id}`, { schedule: ended });
    const hook = { name: "Hook", prompt: "Read it.", botId };
    const webhook = await api("POST", "/api/webhooks", hook);
    expect(webhook.status).toBe(201);
    // A webhook may have no instructions of its own: the sender's request carries the task.
    for (const field of ["name", "botId"] as const) {
      await bad(`webhook create ${field}`, "POST", "/api/webhooks", { ...hook, [field]: "" });
      await bad(`webhook change ${field}`, "PATCH", `/api/webhooks/${webhook.body.webhook.id}`, { [field]: "" });
    }
    await bad("app trigger create blank", "POST", "/api/app-triggers", { name: "", prompt: "", botId, app: "", event: "" });
    await bad("app trigger create nothing", "POST", "/api/app-triggers", {});
    await bad("app trigger change unknown", "PATCH", "/api/app-triggers/nope", { name: "" });
    expect(Object.entries(seen).filter(([, status]) => status >= 500 || status < 400)).toEqual([]);
    expect(Object.entries(seen).filter(([label, status]) => label.startsWith("routine") && status !== 400)).toEqual([]);
  } finally {
    await fixture.close();
  }
}, 120_000);
