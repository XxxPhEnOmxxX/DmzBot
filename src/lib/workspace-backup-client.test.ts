import { describe, expect, it } from "vitest";
import { applyWorkspaceClientState, collectWorkspaceClientState } from "./workspace-backup-client";
import { SEND_KEY_KEY } from "./send-key";

function memory(values: Record<string, string>) {
  const entries = new Map(Object.entries(values));
  return { entries, getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); }, removeItem: (key: string) => { entries.delete(key); } };
}

describe("full-backup browser state", () => {
  it("exports exact app drafts/preferences, never saved webhook credentials or auth/cache keys", () => {
    const storage = memory({ "dmz-drafts": "draft", "dmz-webhook-credentials": "private URL", "dmz-skin": "daylight", "auth-token": "secret", "dmz-connected-apps": "cached accounts", "dmz-email-gate": "identity", "dmz-pending-workspace-restore": "old" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "dmz-drafts": "draft", "dmz-skin": "daylight" });
  });

  it("replaces only allowlisted keys and clears old drafts absent from the backup", () => {
    const storage = memory({ "dmz-drafts": "old", "dmz-draft-attachments": "old attachment", "auth-token": "keep", "dmz-webhook-credentials": "destination URL" });
    applyWorkspaceClientState({ "dmz-drafts": "restored", "dmz-show-threads": "false" }, storage);
    expect(Object.fromEntries(storage.entries)).toEqual({ "dmz-drafts": "restored", "dmz-show-threads": "false", "auth-token": "keep", "dmz-webhook-credentials": "destination URL" });
  });

  it("carries the run card visibility choice in a workspace backup", () => {
    const storage = memory({ "dmz-show-run-card": "0" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "dmz-show-run-card": "0" });
    applyWorkspaceClientState({ "dmz-show-run-card": "1" }, storage);
    expect(storage.getItem("dmz-show-run-card")).toBe("1");
  });

  it("carries the send key choice in a workspace backup", () => {
    const storage = memory({ [SEND_KEY_KEY]: "mod-enter" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "dmz-send-key": "mod-enter" });
    applyWorkspaceClientState({ "dmz-send-key": "enter" }, storage);
    expect(storage.getItem(SEND_KEY_KEY)).toBe("enter");
  });

  it("carries the message color choice and leaves older backups opted out", () => {
    const storage = memory({ "dmz-color-user-bubbles": "1" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "dmz-color-user-bubbles": "1" });
    applyWorkspaceClientState({ "dmz-color-user-bubbles": "0" }, storage);
    expect(storage.getItem("dmz-color-user-bubbles")).toBe("0");
    applyWorkspaceClientState({}, storage);
    expect(storage.getItem("dmz-color-user-bubbles")).toBeNull();
  });

  it("carries the chat width choice and clears it for older backups", () => {
    const storage = memory({ "dmz-chat-width": "full" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "dmz-chat-width": "full" });
    applyWorkspaceClientState({ "dmz-chat-width": "wide" }, storage);
    expect(storage.getItem("dmz-chat-width")).toBe("wide");
    applyWorkspaceClientState({}, storage);
    expect(storage.getItem("dmz-chat-width")).toBeNull();
  });

  it.each([null, [], { "auth-token": "injected" }, { "dmz-webhook-credentials": "source URL" }, { "dmz-drafts": 1 }])("rejects invalid client state before clearing anything (%j)", (value) => {
    const storage = memory({ "dmz-drafts": "old", "auth-token": "keep" });
    expect(() => applyWorkspaceClientState(value, storage)).toThrow("Invalid backup browser state");
    expect(Object.fromEntries(storage.entries)).toEqual({ "dmz-drafts": "old", "auth-token": "keep" });
  });

  it("rolls browser state back if restored values exceed storage quota", () => {
    const storage = memory({ "dmz-drafts": "old", "dmz-skin": "daylight", "auth-token": "keep" });
    const original = storage.setItem;
    storage.setItem = (key, value) => { if (value === "too large") throw new Error("quota"); original(key, value); };
    expect(() => applyWorkspaceClientState({ "dmz-drafts": "too large" }, storage)).toThrow("quota");
    expect(Object.fromEntries(storage.entries)).toEqual({ "dmz-drafts": "old", "dmz-skin": "daylight", "auth-token": "keep" });
  });
});
