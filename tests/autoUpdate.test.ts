import { describe, expect, it, vi } from "vitest";
import { autoUpdate, createAutoUpdater } from "../src/geometry/autoUpdate";

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

describe("createAutoUpdater", () => {
  it("attaches window listeners once and keeps them across setElements calls", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const scrollAdds = () => add.mock.calls.filter(([type]) => type === "scroll").length;

    const updater = createAutoUpdater(() => {});
    expect(scrollAdds()).toBe(1);

    // Step changes swap observed elements without re-subscribing the window.
    updater.setElements([document.body]);
    updater.setElements([document.documentElement, null]);
    expect(scrollAdds()).toBe(1);

    updater.stop();
    expect(remove.mock.calls.filter(([type]) => type === "scroll").length).toBe(1);

    add.mockRestore();
    remove.mockRestore();
  });

  it("still reacts to scroll after elements were swapped", async () => {
    const callback = vi.fn();
    const updater = createAutoUpdater(callback);
    updater.setElements([document.body]);
    updater.setElements([]);

    window.dispatchEvent(new Event("scroll"));
    await nextFrame();
    expect(callback).toHaveBeenCalledTimes(1);

    updater.stop();
  });

  it("coalesces bursts of events into one callback per frame", async () => {
    const callback = vi.fn();
    const updater = createAutoUpdater(callback);

    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    await nextFrame();

    expect(callback).toHaveBeenCalledTimes(1);
    updater.stop();
  });

  it("stop() cancels a pending frame", async () => {
    const callback = vi.fn();
    const updater = createAutoUpdater(callback);

    window.dispatchEvent(new Event("scroll"));
    updater.stop();
    await nextFrame();

    expect(callback).not.toHaveBeenCalled();
  });
});

describe("following an element in motion", () => {
  const frames = async (count: number) => {
    for (let i = 0; i < count; i++) await nextFrame();
  };

  const mount = () => {
    const parent = document.createElement("div");
    const el = document.createElement("div");
    parent.append(el);
    document.body.append(parent);
    let x = 0;
    el.getBoundingClientRect = () => ({ x, y: 0, width: 10, height: 10 }) as DOMRect;
    return { parent, el, moveTo: (value: number) => (x = value) };
  };

  it("keeps calling back while the element moves and stops once it rests", async () => {
    const { el, moveTo } = mount();
    const callback = vi.fn();
    const updater = createAutoUpdater(callback);
    updater.setElements([el]);
    await nextFrame();
    expect(callback).not.toHaveBeenCalled(); // at rest: measured, nothing to report

    for (const x of [5, 10, 15]) {
      moveTo(x);
      await nextFrame();
    }
    expect(callback.mock.calls.length).toBeGreaterThanOrEqual(2);

    await frames(10);
    const settled = callback.mock.calls.length;
    moveTo(99); // no signal: nobody is polling any more
    await frames(3);
    expect(callback).toHaveBeenCalledTimes(settled);
    updater.stop();
  });

  it("resumes on a transition of an ancestor, not of an unrelated element", async () => {
    const { parent, el } = mount();
    const other = document.createElement("div");
    document.body.append(other);
    const callback = vi.fn();
    const updater = createAutoUpdater(callback);
    updater.setElements([el]);
    await frames(10);

    other.dispatchEvent(new Event("transitionstart", { bubbles: true }));
    await nextFrame();
    expect(callback).not.toHaveBeenCalled();

    parent.dispatchEvent(new Event("transitionstart", { bubbles: true }));
    await nextFrame();
    expect(callback).toHaveBeenCalledOnce();

    updater.stop();
    parent.dispatchEvent(new Event("transitionend", { bubbles: true }));
    await nextFrame();
    expect(callback).toHaveBeenCalledOnce();
  });
});

describe("autoUpdate (compat wrapper)", () => {
  it("returns a cleanup that detaches everything", async () => {
    const callback = vi.fn();
    const stop = autoUpdate([document.body], callback);

    window.dispatchEvent(new Event("scroll"));
    await nextFrame();
    expect(callback).toHaveBeenCalledTimes(1);

    stop();
    window.dispatchEvent(new Event("scroll"));
    await nextFrame();
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
