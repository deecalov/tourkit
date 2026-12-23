import { beforeEach, describe, expect, it } from "vitest";
import { composedContains, createClipper } from "../src/geometry/clip";
import { targetRect } from "../src/geometry/rect";
import { fakeRect, withRect } from "./helpers";

/** The rect arithmetic only; the containing-block rules are covered in a browser. */
const box = (style: string, rect: DOMRect, parent: Element = document.body): HTMLElement => {
  const el = document.createElement("div");
  el.style.cssText = style;
  parent.append(el);
  return withRect(el, rect) as HTMLElement;
};

const visible = (el: Element) => createClipper()(el, targetRect(el));

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("createClipper", () => {
  it("returns the same rect object when nothing clips", () => {
    const el = box("", fakeRect(10, 10, 50, 20), box("", fakeRect(0, 0, 5, 5)));
    const rect = targetRect(el);
    expect(createClipper()(el, rect)).toBe(rect);
  });

  it("intersects with every scroller on the way up", () => {
    const outer = box("overflow:auto", fakeRect(0, 100, 200, 100));
    const inner = box("overflow:hidden", fakeRect(20, 50, 400, 400), outer);
    const el = box("", fakeRect(0, 0, 500, 500), inner);
    expect(visible(el)).toEqual({ x: 20, y: 100, width: 180, height: 100 });
  });

  it("collapses onto the edge the element left through", () => {
    const scroller = box("overflow:auto", fakeRect(0, 100, 200, 100));
    const el = box("", fakeRect(10, 40, 50, 20), scroller);
    expect(visible(el)).toEqual({ x: 10, y: 100, width: 50, height: 0 });
  });

  it("ignores sub-pixel overhang", () => {
    const scroller = box("overflow:auto", fakeRect(0, 0, 100, 100));
    const el = box("", fakeRect(0, 0, 100.6, 50), scroller);
    expect(visible(el).width).toBe(100.6);
  });

  it("does not clip fixed elements, nor absolute ones by a static scroller", () => {
    const scroller = box("overflow:hidden", fakeRect(0, 0, 10, 10));
    const fixed = box("position:fixed", fakeRect(50, 50, 40, 40), scroller);
    const absolute = box("position:absolute", fakeRect(50, 50, 40, 40), scroller);
    expect(visible(fixed).width).toBe(40);
    expect(visible(absolute).width).toBe(40);

    scroller.style.position = "relative";
    expect(visible(absolute).width).toBe(0);
  });
});

describe("composedContains", () => {
  it("looks through shadow boundaries", () => {
    const host = box("", fakeRect(0, 0, 1, 1));
    const inner = document.createElement("i");
    host.attachShadow({ mode: "open" }).append(inner);
    expect(composedContains(document.body, inner)).toBe(true);
    expect(composedContains(inner, host)).toBe(false);
  });
});
