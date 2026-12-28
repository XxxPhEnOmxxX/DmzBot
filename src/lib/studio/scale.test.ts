// How much of the Studio is on the page whatever the size of the organisation (2026-12-27-86): the number the measurement
// of frames depends on, and the only part of it that does not change with the machine.
import { describe, expect, it } from "vitest";
import { centred, createCamera, fitScale } from "./camera";
import { createDetail, expandAll, openedAt, sizeAt, treeAt, type StudioLook } from "./detail";
import { studioFixture, type FixtureSize } from "./fixtures";
import { layoutTree } from "./layout";
import type { OpenedChoice } from "./opened";
import { buildTree } from "./tree";
import { MAX_DRAWN, visibleKeys } from "./visible";

const SCREENS = [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 3840, height: 2160 }];
const LOOKS: readonly StudioLook[] = ["structure", "resources", "links", "activity"];

function mapOf(size: FixtureSize, look: StudioLook, choice: (tree: ReturnType<typeof buildTree>) => OpenedChoice) {
  const whole = buildTree(studioFixture(size)), chosen = choice(whole);
  return (scale: number) => {
    const showing = { detail: createDetail(createCamera({ x: 0, y: 0, scale })).get(), look, advanced: true };
    const tree = treeAt(whole, showing);
    return layoutTree(tree, openedAt(whole, { ...showing, choice: chosen }), sizeAt(showing.detail));
  };
}

describe.each([30, 300, 1200] as const)("an organisation of %i", (size) => {
  it("opens with sixty places or fewer", () => {
    const layout = mapOf(size, "structure", () => new Map())(0.6);
    expect(layout.boxes.size).toBeGreaterThan(1);
    expect(layout.boxes.size).toBeLessThanOrEqual(60);
  });

  it.each(LOOKS)("never has more than the ceiling on the page, with everything open: %s", (look) => {
    const at = mapOf(size, look, expandAll);
    let most = 0;
    for (const scale of [0.26, 0.45, 0.6, 0.9, 1.3, 1.7]) {
      const { boxes, bounds } = at(scale);
      for (const screen of SCREENS) for (let down = 0; down <= 1; down += 0.125) for (const across of [0.1, 0.35, 0.5, 0.65, 0.9]) {
        const view = { x: screen.width / 2 - (bounds.x + bounds.width * across) * scale, y: screen.height / 2 - (bounds.y + bounds.height * down) * scale, scale };
        most = Math.max(most, visibleKeys({ boxes }, view, screen).length);
      }
      const all = visibleKeys({ boxes }, centred(bounds, SCREENS[0]!, fitScale(bounds, SCREENS[0]!)), SCREENS[0]!);
      most = Math.max(most, all.length);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(MAX_DRAWN);
  });
});
