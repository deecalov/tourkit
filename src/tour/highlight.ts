import { resolveTarget } from "../core/engine";
import { definedOnly, getDefaultOptions } from "../core/options";
import type { OverlayOptions, ScrollOptions, TargetRef } from "../core/types";
import { createAutoUpdater, type AutoUpdater } from "../geometry/autoUpdate";
import { createClipper } from "../geometry/clip";
import { inflate, targetRect, type Rect } from "../geometry/rect";
import { scrollTargetIntoView } from "../geometry/scrollIntoView";
import { watchDom } from "../geometry/watchDom";
import { h, inHintPopover, raf } from "../ui/dom";
import { activeElement } from "../ui/focus";
import { acquireHostClass, HIGHLIGHT_ACTIVE_CLASS } from "../ui/hostFlags";
import { SpotlightOverlay } from "../ui/overlay";
import { mountRoot } from "../ui/root";

export interface HighlightOptions {
  overlay?: Partial<OverlayOptions>;
  /** Scroll the target into view; `false` disables. */
  scroll?: Partial<ScrollOptions> | false;
  /**
   * Dismiss on Esc (default true), unless the host already handled that Esc
   * (`event.defaultPrevented`). Backdrop clicks obey `overlay.clickToExit`.
   */
  exitOnEsc?: boolean;
  /** Mark `<body>` with `tk-highlight-active` while the spotlight is up. */
  hostClasses?: boolean;
  theme?: string;
  zIndex?: number;
  container?: Element;
  /** Scope for resolving string selectors (e.g. a `ShadowRoot`). */
  root?: Document | ShadowRoot | Element;
  classes?: { overlay?: string };
}

/** Per-call overrides for `Highlight.move`. */
export interface HighlightMoveOptions {
  /** Scroll the new target into view (default: the instance's `scroll` policy). */
  scroll?: boolean;
}

export interface Highlight {
  /**
   * Moves the spotlight to another target: the cutout flows to it and the
   * page scrolls it into view. Pass `{ scroll: false }` when the caller is
   * only re-pointing at an equivalent element (a re-rendered node) and the
   * viewport must stay where the user left it.
   */
  move(target: TargetRef, options?: HighlightMoveOptions): void;
  /**
   * Re-syncs the cutout with the current DOM geometry. Cheap and silent: no
   * animation, no scrolling. A string or function target is resolved again,
   * so a target replaced by a re-render is picked up automatically.
   */
  refresh(): void;
  /** Removes the spotlight and all listeners. */
  destroy(): void;
  readonly isActive: boolean;
}

const noopHighlight: Highlight = {
  move: () => {},
  refresh: () => {},
  destroy: () => {},
  isActive: false,
};

/**
 * Standalone spotlight without a tour: dims the page and cuts a hole around
 * the target — no tooltip, no focus management. Reuses the tour's overlay,
 * geometry tracking and scrolling, so it works inside transform/filter
 * stacking contexts and follows the target on scroll/resize.
 */
export function highlight(target: TargetRef, options: HighlightOptions = {}): Highlight {
  if (typeof window === "undefined" || typeof document === "undefined") {
    console.warn("[tourkit] highlight() is a no-op outside the browser.");
    return noopHighlight;
  }

  const defaults = getDefaultOptions();
  const overlayOptions: OverlayOptions = { ...defaults.overlay, ...definedOnly(options.overlay) };
  const scrollOptions: ScrollOptions | false =
    options.scroll === false ? false : { ...defaults.scroll, ...definedOnly(options.scroll) };
  const exitOnEsc = options.exitOnEsc ?? true;

  let currentTarget: TargetRef = target;
  let active = true;

  const root = h("div", { className: "tk-root tk-highlight" });
  if (options.theme) root.dataset["tkTheme"] = options.theme;
  if (options.zIndex !== undefined) root.style.setProperty("--tk-z", String(options.zIndex));

  const overlay = new SpotlightOverlay(
    overlayOptions,
    { onBackdropClick: () => api.destroy() },
    options.classes?.overlay
  );
  root.append(overlay.el);
  const host = mountRoot(root, options.container);
  raf(() => root.classList.add("tk-root--visible"));

  const releaseHostClass =
    options.hostClasses === false ? null : acquireHostClass(HIGHLIGHT_ACTIVE_CLASS);

  let clip = createClipper();
  /** The element the target resolved to last; `undefined` before the first look. */
  let observed: Element | null | undefined;
  let stopWatching: (() => void) | null = null;

  /**
   * Resolves the target and keeps the observers on it: a re-render replaces
   * the node, and watching the dead one would miss every change after that.
   * While there is nothing to observe, the DOM is watched for its return.
   */
  const track = (): Element | null => {
    const found = resolveTarget(currentTarget, options.root);
    const el = found?.isConnected ? found : null;
    if (el !== observed) {
      observed = el;
      updater.setElements([el]);
      host.place(el);
    } else if (host.isStranded()) {
      host.place(el);
    }

    if (el) {
      stopWatching?.();
      stopWatching = null;
    } else {
      stopWatching ??= watchDom(options.root, sync);
    }
    return el;
  };

  const stageRect = (): Rect | null => {
    const el = track();
    if (!el) return null;
    const rect = targetRect(el);
    if (rect.width === 0 && rect.height === 0) return null;

    const visible = clip(el, rect);
    const empty = visible !== rect && (visible.width === 0 || visible.height === 0);
    return empty ? null : inflate(visible, overlayOptions.padding);
  };

  const present = (animate: boolean, scroll = true) => {
    clip = createClipper();
    const el = track();
    if (el && scrollOptions && scroll) scrollTargetIntoView(el, scrollOptions);
    overlay.setStage(stageRect(), animate);
  };

  const sync = () => overlay.refresh(stageRect());
  const updater: AutoUpdater = createAutoUpdater(sync);

  const onKeyDown = (e: KeyboardEvent) => {
    // Esc the host already consumed (its own dialog) must not also kill the
    // spotlight — see the same guard in the tour renderer.
    // A hint popover above the spotlight owns the Esc as well.
    if (e.key === "Escape" && exitOnEsc && !e.defaultPrevented && !inHintPopover(activeElement())) {
      e.preventDefault();
      api.destroy();
    }
  };
  document.addEventListener("keydown", onKeyDown);

  const api: Highlight = {
    move(next, moveOptions) {
      if (!active) return;
      currentTarget = next;
      present(true, moveOptions?.scroll ?? true);
    },

    refresh() {
      if (!active) return;
      clip = createClipper();
      sync();
    },

    destroy() {
      if (!active) return;
      active = false;
      document.removeEventListener("keydown", onKeyDown);
      updater.stop();
      stopWatching?.();
      overlay.destroy();
      root.remove();
      releaseHostClass?.();
    },

    get isActive() {
      return active;
    },
  };

  present(false);
  return api;
}
