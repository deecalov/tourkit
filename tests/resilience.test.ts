import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveTarget } from "../src/core/engine";
import type { TourEvents } from "../src/core/types";
import { scrollTargetIntoView } from "../src/geometry/scrollIntoView";
import { normalizeSteps } from "../src/tour/steps";
import { getDefaultOptions } from "../src/core/options";
import { fakeRect, mountHints, mountTour, overlayPath, withRect } from "./helpers";

/** Post-0.7.2 audit: what a host page can throw at a running tour. */
const element = (id: string, rect = fakeRect(100, 100, 50, 20)): HTMLElement => {
  const el = document.createElement("button");
  el.id = id;
  document.body.append(el);
  return withRect(el, rect) as HTMLElement;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const content = () => document.querySelector(".tk-tooltip__content")?.textContent;
const roots = () => document.querySelectorAll(".tk-root");

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("targets that cannot be resolved", () => {
  it("an invalid selector is reported once and the step floats", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    // React's useId() produces ids like this; "#:r1:" is not a valid selector.
    const tour = mountTour({ steps: [{ target: "#:r1:", content: "one" }, { content: "two" }] });

    expect(await tour.start()).toBe(true);
    tour.refresh();
    tour.refresh();
    expect(content()).toBe("one");
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls[0]![0]).toContain("#:r1:");

    await tour.next();
    expect(content()).toBe("two");
    error.mockRestore();
  });

  it("a throwing target function does not block navigation", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const tour = mountTour({
      steps: [
        { content: "one" },
        {
          target: () => {
            throw new Error("ref is null");
          },
          content: "two",
        },
        { content: "three" },
      ],
    });
    await tour.start();
    await tour.next();
    expect(content()).toBe("two");
    await tour.next();
    expect(content()).toBe("three");
    error.mockRestore();
  });

  it("a target function returning undefined counts as missing", () => {
    expect(resolveTarget((() => undefined) as unknown as () => null)).toBeNull();
  });

  it("prefers the first visible match, falling back to the first one", () => {
    document.body.innerHTML = `<i class="m" id="a" style="display:none"></i><i class="m" id="b"></i>`;
    expect(resolveTarget(".m")?.id).toBe("b");

    document.getElementById("b")!.style.display = "none";
    expect(resolveTarget(".m")?.id).toBe("a");
  });
});

describe("start({ replace: true }) called several times at once", () => {
  const make = (text: string) => mountTour({ steps: [{ content: text }] });

  it("leaves only the last tour on screen", async () => {
    const [a, b, c] = [make("a"), make("b"), make("c")];
    const results = await Promise.all([a, b, c].map((tour) => tour.start({ replace: true })));

    expect(results).toEqual([false, false, true]);
    expect(roots()).toHaveLength(1);
    expect(content()).toBe("c");
  });

  it("also replaces a tour that is still starting", async () => {
    const slow = mountTour({
      steps: [{ content: "slow", onBeforeShow: () => sleep(30) }],
    });
    const first = slow.start();
    const second = make("fast").start({ replace: true });

    await first;
    expect(await second).toBe(true);
    expect(roots()).toHaveLength(1);
    expect(content()).toBe("fast");
  });

  it("destroy() while waiting for the previous tour cancels the start", async () => {
    await make("old").start();
    const next = make("new");
    const started = next.start({ replace: true });
    next.destroy();

    expect(await started).toBe(false);
    expect(roots()).toHaveLength(0);
  });

  it("exit() while waiting for the previous tour cancels the start", async () => {
    await make("old").start();
    const next = make("new");
    const started = next.start({ replace: true });
    void next.exit(true);

    expect(await started).toBe(false);
    expect(roots()).toHaveLength(0);
  });

  it("a repeated start() of a running tour keeps it registered", async () => {
    const running = make("running");
    await running.start();
    expect(await running.start()).toBe(false);

    await make("next").start({ replace: true });
    expect(running.isActive).toBe(false);
  });
});

describe("waitForTarget", () => {
  const skip = { timeoutMs: 30, onTimeout: "skip" as const };

  it("onTimeout 'skip' keeps going backwards after Back", async () => {
    const tour = mountTour({
      waitForTarget: skip,
      steps: [{ content: "one" }, { target: "#never", content: "two" }, { content: "three" }],
    });
    await tour.start();
    await tour.goTo(2);
    await tour.back();
    expect(tour.index).toBe(1);

    await vi.waitFor(() => expect(tour.index).toBe(0));
  });

  it("the direction survives a live options update", async () => {
    const tour = mountTour({
      waitForTarget: skip,
      steps: [{ content: "one" }, { target: "#never", content: "two" }, { content: "three" }],
    });
    await tour.start();
    await tour.goTo(2);
    await tour.back();
    tour.setOptions({ progress: true });

    await vi.waitFor(() => expect(tour.index).toBe(0));
  });

  it("a lost target is watched again and never skips the step the user is on", async () => {
    const el = element("t");
    const tour = mountTour({
      waitForTarget: skip,
      overlay: { transitionMs: 0 },
      steps: [{ target: "#t", content: "one" }, { content: "two" }],
    });
    await tour.start();
    el.remove();
    tour.refresh();
    await sleep(60);
    expect(tour.index).toBe(0);
  });

  it("re-anchors when a lost target returns", async () => {
    const el = element("t");
    const tour = mountTour({
      overlay: { transitionMs: 0 },
      steps: [{ target: "#t", content: "one" }],
    });
    await tour.start();
    el.remove();
    tour.refresh();
    await sleep(40);

    element("t", fakeRect(200, 100, 50, 20));
    await vi.waitFor(() => expect(overlayPath()).toContain("M200 92"));
  });
});

describe("exit event", () => {
  const run = async (end: (tour: ReturnType<typeof mountTour>) => Promise<unknown>) => {
    const tour = mountTour({ steps: [{ content: "one" }, { content: "two" }] });
    const exit = vi.fn<TourEvents["exit"]>();
    tour.on("exit", exit);
    await tour.start();
    await tour.next();
    await end(tour);
    return exit.mock.calls;
  };

  it("reports the step the user left on and why", async () => {
    expect(await run((tour) => tour.exit())).toEqual([[{ index: 1, reason: "exited" }]]);
    expect(await run((tour) => tour.next())).toEqual([[{ index: 1, reason: "finished" }]]);
    expect(await run((tour) => tour.complete())).toEqual([[{ index: 1, reason: "finished" }]]);
  });

  it("reports the close button as skipped", async () => {
    const calls = await run(async () => {
      document.querySelector<HTMLButtonElement>(".tk-tooltip__close")!.click();
      await vi.waitFor(() => expect(roots()).toHaveLength(0));
    });
    expect(calls).toEqual([[{ index: 1, reason: "skipped" }]]);
  });
});

describe("step content", () => {
  it("keeps a step that has only a title", () => {
    const steps = normalizeSteps([{ title: "Only a title", content: "" }], getDefaultOptions());
    expect(steps).toHaveLength(1);
  });

  it("says so when an empty step is dropped", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(normalizeSteps([{ target: "#a", content: "" }], getDefaultOptions())).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("step 1"));
    warn.mockRestore();
  });

  it("announces an HTML title as plain text", async () => {
    await mountTour({
      allowHTML: true,
      steps: [{ title: "<b>Hi</b> &amp; you", content: "x" }],
    }).start();
    expect(document.querySelector(".tk-live")?.textContent).toBe("Step 1 of 1: Hi & you");
  });
});

describe("reduced motion", () => {
  const scrollWith = (reduce: boolean) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce, media: query }));
    const el = element("far", fakeRect(0, 5000, 50, 20));
    const spy = vi.fn();
    el.scrollIntoView = spy;
    scrollTargetIntoView(el, { block: "center", behavior: "smooth", padding: 24 });
    vi.unstubAllGlobals();
    return spy.mock.calls[0]![0].behavior;
  };

  it("scrolls to targets without animation", () => {
    expect(scrollWith(true)).toBe("instant");
    expect(scrollWith(false)).toBe("smooth");
  });
});

describe("hints without a usable target", () => {
  it("open() refuses and says why", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const hints = mountHints({ hints: [{ target: "#none", content: "x" }] }).render();
    hints.open(0);

    expect(document.querySelector(".tk-hint-popover")).toBeNull();
    expect(document.body.classList.contains("tk-hints-open")).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("target"));
    warn.mockRestore();
  });
});
