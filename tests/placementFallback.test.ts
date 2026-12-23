// @vitest-environment node
import { describe, expect, it } from "vitest";
import { resolvePlacement } from "../src/geometry/placement";
import type { Rect } from "../src/geometry/rect";

const viewport: Rect = { x: 0, y: 0, width: 360, height: 640 };
const tooltip = { width: 340, height: 170 };
const precedence: Array<"top" | "bottom" | "left" | "right"> = ["bottom", "top", "right", "left"];

const resolve = (target: Rect, desired: Parameters<typeof resolvePlacement>[0] = "bottom") =>
  resolvePlacement(desired, target, tooltip, viewport, precedence);

const overlapY = (y: number, target: Rect) =>
  Math.max(0, Math.min(y + tooltip.height, target.y + target.height) - Math.max(y, target.y));

describe("resolvePlacement when no side has room", () => {
  it("docks to the edge that covers the target least", () => {
    const lowerHalfFree: Rect = { x: 10, y: 100, width: 340, height: 380 };
    const r = resolve(lowerHalfFree);

    expect(r.side).toBe("bottom");
    expect(r.y).toBe(640 - 170 - 8);
    expect(r.arrow).toBeNull(); // it overlaps the target: nothing to point at
    expect(overlapY(r.y, lowerHalfFree)).toBe(18);
  });

  it("picks another side than the desired one when that covers less", () => {
    const upperFree: Rect = { x: 10, y: 160, width: 340, height: 380 };
    expect(resolve(upperFree).side).toBe("top");
    expect(resolve(upperFree).y).toBe(8);
  });

  it("still centers over a target that fills the screen", () => {
    const r = resolve({ x: 0, y: 0, width: 360, height: 640 });
    expect(r.side).toBe("center");
    expect(r.y).toBe((640 - 170) / 2);
  });

  it("keeps an explicit center", () => {
    expect(resolve({ x: 10, y: 100, width: 340, height: 380 }, "center").side).toBe("center");
  });
});
