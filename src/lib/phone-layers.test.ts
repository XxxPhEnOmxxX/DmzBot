// What the back button of a phone closes inside a screen, one level at a time (2026-12-27-87, T14).
import { describe, expect, it, vi } from "vitest";
import { addPhoneLayer, phoneLayerBack, phoneLayerCount, subscribePhoneLayers } from "./phone-layers";

describe("the layers of a screen", () => {
  it("closes the highest level first, however they were added, and counts what is left", () => {
    const closed: string[] = [], heard = vi.fn(), stop = subscribePhoneLayers(heard);
    const modal = addPhoneLayer(3, () => closed.push("modal")), page = addPhoneLayer(0, () => closed.push("page")), family = addPhoneLayer(1, () => closed.push("family"));
    expect(phoneLayerCount()).toBe(3);
    expect(heard).toHaveBeenCalledTimes(3);
    phoneLayerBack(); modal();
    phoneLayerBack(); family();
    phoneLayerBack(); page();
    expect(closed).toEqual(["modal", "family", "page"]);
    expect(phoneLayerCount()).toBe(0);
    phoneLayerBack();
    expect(closed).toHaveLength(3);
    stop();
  });
});
