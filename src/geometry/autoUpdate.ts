import { caf, raf } from "../ui/dom";
import { composedContains } from "./clip";

/**
 * Reusable watcher behind `autoUpdate`: viewport-level listeners (capture
 * scroll, window resize, a ResizeObserver on the document element) are
 * attached once and live for the whole tour; only the set of observed
 * elements changes between steps. The callback is coalesced to at most one
 * invocation per animation frame.
 */
export interface AutoUpdater {
  /** Swaps the observed elements without touching the window listeners. */
  setElements(elements: Array<Element | null>): void;
  stop(): void;
}

/** CSS motion moves an element without any scroll or resize event. */
const MOTION_EVENTS = [
  "animationstart",
  "animationend",
  "animationcancel",
  "transitionstart",
  "transitionend",
  "transitioncancel",
];

/** Frames the observed boxes have to stand still before following them stops. */
const STILL_FRAMES = 6;

export function createAutoUpdater(callback: () => void): AutoUpdater {
  let frame = 0;
  let stopped = false;
  /** A signal arrived: the callback is due on the next frame. */
  let due = false;
  let tracked: Element[] = [];
  /** Remaining frames of following; 0 = idle, no polling. */
  let following = 0;
  /** Boxes seen on the previous followed frame; `null` = not measured yet. */
  let boxes: string | null = null;

  const measure = () =>
    tracked
      .map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return `${x},${y},${width},${height}`;
      })
      .join();

  const tick = () => {
    frame = 0;
    let run = due;
    due = false;

    // Measured before the callback writes anything: no extra layout.
    if (following > 0) {
      const next = measure();
      if (boxes === null || next === boxes) {
        following -= 1;
      } else {
        following = STILL_FRAMES;
        run = true;
      }
      boxes = next;
    }

    if (run) callback();
    if (following > 0) request();
  };

  const request = () => {
    if (!frame && !stopped) frame = raf(tick);
  };

  const schedule = () => {
    due = true;
    request();
  };

  /**
   * Follows the elements frame by frame until they come to rest. Used after
   * they change (a panel may still be sliding in) and when an animation or
   * transition starts on them or an ancestor.
   */
  const follow = () => {
    following = STILL_FRAMES;
    request();
  };

  const onMotion = (event: Event) => {
    if (!tracked.some((el) => composedContains(event.target, el))) return;
    // An ending animation may already have put the element in its final place.
    due = true;
    follow();
  };

  window.addEventListener("scroll", schedule, { capture: true, passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  for (const type of MOTION_EVENTS) window.addEventListener(type, onMotion, true);

  let resizeObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(schedule);
    // The document element grows/shrinks with page content, so observing it
    // catches layout shifts (images/fonts loading) that move the target
    // without firing any scroll or window resize event.
    resizeObserver.observe(document.documentElement);
  }

  return {
    setElements(elements) {
      tracked = elements.filter((el): el is Element => el !== null);
      boxes = null;
      if (tracked.length > 0) follow();

      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(document.documentElement);
      for (const el of tracked) resizeObserver.observe(el);
    },
    stop() {
      stopped = true;
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      for (const type of MOTION_EVENTS) window.removeEventListener(type, onMotion, true);
      resizeObserver?.disconnect();
      if (frame) caf(frame);
    },
  };
}

/**
 * Watches the signals that commonly move the target relative to the viewport
 * (scrolling in any container, window resize, element/document resize, CSS
 * animations and transitions) and invokes the callback at most once per
 * animation frame. While an element is in motion it is followed every frame.
 *
 * Not covered: sibling DOM reordering and transforms set without a transition
 * that leave every observed size untouched — call `tour.refresh()` after such
 * mutations.
 *
 * Returns a cleanup function.
 */
export function autoUpdate(elements: Array<Element | null>, callback: () => void): () => void {
  const updater = createAutoUpdater(callback);
  updater.setElements(elements);
  return () => updater.stop();
}
