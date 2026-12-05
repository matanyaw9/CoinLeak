// The edge scrolling step while dragging a category.

import { describe, expect, it } from "vitest";
import { scrollStep } from "./use-drag-scroll";

describe("scrollStep", () => {
  it("does not scroll away from the edges", () => {
    expect(scrollStep(400, 0, 800)).toBe(0);
  });

  it("scrolls down near the bottom, faster closer to it", () => {
    const near = scrollStep(790, 0, 800);
    const less = scrollStep(730, 0, 800);
    expect(near).toBeGreaterThan(less);
    expect(less).toBeGreaterThan(0);
  });

  it("scrolls up near the top, and never faster than at the edge", () => {
    expect(scrollStep(70, 64, 800)).toBeLessThan(0);
    expect(scrollStep(0, 64, 800)).toBe(scrollStep(64, 64, 800));
  });
});
