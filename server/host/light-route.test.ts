import { describe, expect, it } from "vitest";

import { lightRouteFor, type LightRouteInput } from "./light-route.ts";

const catalog = {
  models: { options: [
    { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
    { id: "claude-haiku-5-5", label: "Haiku 5.5", effortLevels: ["low", "medium"] as const },
  ] },
};

const base = (): LightRouteInput => ({
  mode: "consult",
  thread: "standing",
  room: false,
  answers: false,
  post: false,
  ownThread: false,
  self: false,
  recipient: { lightPeerTurns: true, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5", effort: "medium" } },
  lightModel: "claude-haiku-5-5",
  instance: catalog,
  refused: false,
  held: () => false,
});

describe("the light route for a teammate's consult or notice", () => {
  it("runs a consult, by default or asked light, on the instance's light model with the bot's effort it offers", () => {
    const light = { selection: { instanceId: "claude", model: "claude-haiku-5-5", effort: "medium" }, label: "Haiku 5.5" };
    expect(lightRouteFor(base())).toEqual(light);
    expect(lightRouteFor({ ...base(), modelTier: "light" })).toEqual(light);
    expect(lightRouteFor({ ...base(), mode: "notify" })).toEqual(light);
  });

  it("leaves out an effort the light model does not offer, and names it by id when the catalog has no label", () => {
    const recipient = { lightPeerTurns: true, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5", effort: "max" as const, variant: "fast" } };
    expect(lightRouteFor({ ...base(), recipient })).toEqual({ selection: { instanceId: "claude", model: "claude-haiku-5-5" }, label: "Haiku 5.5" });
    expect(lightRouteFor({ ...base(), recipient, instance: { models: { options: [{ id: "claude-haiku-5-5" }] } } }))
      .toEqual({ selection: { instanceId: "claude", model: "claude-haiku-5-5" }, label: "claude-haiku-5-5" });
  });

  const off: Array<[string, Partial<LightRouteInput>]> = [
    ["work", { mode: "work" }],
    ["asked on its own model", { modelTier: "default" }],
    ["to a room", { room: true }],
    ["a new thread", { thread: "new" }],
    ["a thread by id", { thread: "t-123" }],
    ["an answer to a question", { answers: true }],
    ["a post", { post: true }],
    ["start_thread's own thread", { ownThread: true }],
    ["to itself", { self: true }],
    ["a bot that did not turn it on", { recipient: { modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } } }],
    ["a bot that turned it off", { recipient: { lightPeerTurns: false, modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } } }],
    ["an instance with no light model", { lightModel: undefined }],
    ["a light model gone from the catalog", { lightModel: "claude-haiku-4" }],
    ["an instance not running", { instance: undefined }],
    ["a light model the instance refused", { refused: true }],
    ["a light model held by its own limit", { held: (selection) => selection.model === "claude-haiku-5-5" }],
  ];
  it.each(off)("goes as today for %s", (_name, change) => {
    expect(lightRouteFor({ ...base(), ...change })).toBeNull();
  });
});
