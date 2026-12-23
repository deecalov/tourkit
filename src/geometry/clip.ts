import type { Rect } from "./rect";

/** Parent element, crossing shadow boundaries (the host's ancestors count too). */
export const parentOf = (el: Element): Element | null =>
  el.parentElement ?? (el.getRootNode() as Partial<ShadowRoot>).host ?? null;

/** `ancestor` contains `el` (or is it), looking through shadow boundaries. */
export function composedContains(ancestor: EventTarget | null, el: Element): boolean {
  for (let node: Element | null = el; node; node = parentOf(node)) {
    if (node === ancestor) return true;
  }
  return false;
}

/**
 * Ancestors whose `overflow` cuts the element off, nearest first. Follows the
 * containing block chain: an absolutely positioned element escapes a static
 * scroller around it, and a fixed one escapes them all. The document's own
 * scroller is left out — the viewport is handled by the callers.
 */
function clippingAncestors(el: Element): Element[] {
  const result: Element[] = [];
  let { position } = getComputedStyle(el);

  for (
    let node = parentOf(el);
    node && node !== document.body && node !== document.documentElement && position !== "fixed";
    node = parentOf(node)
  ) {
    const style = getComputedStyle(node);
    // A transformed ancestor is a containing block too, even when static. (jsdom
    // reports "" for both defaults.)
    const positioned =
      !/^(static)?$/.test(style.position) || !/^(none)?$/.test(style.getPropertyValue("transform"));
    if (position === "absolute" && !positioned) continue;

    position = style.position;
    // The shorthand too: jsdom does not expand `overflow` into its longhands.
    if (
      /auto|scroll|hidden|clip/.test(style.overflow + style.overflowX + style.overflowY) &&
      !/^(inline|contents)$/.test(style.display)
    ) {
      result.push(node);
    }
  }
  return result;
}

/** Overhang up to a pixel is rounding of `clientWidth`, not clipping. */
const cut = (value: number, min: number, max: number): number =>
  value < min - 1 ? min : value > max + 1 ? max : value;

/**
 * Returns a function that reduces an element's rect to the part its scrollers
 * leave visible: highlighting the rest would light up whatever the page shows
 * around the scroller. A fully hidden element yields a zero-size rect on the
 * edge it left through; an unclipped one gets its rect back unchanged.
 *
 * Ancestors are looked up once per element (getComputedStyle on every scroll
 * frame would be a style recalc per level), so create a new clipper when the
 * page structure may have changed.
 */
export function createClipper(): (el: Element, rect: Rect) => Rect {
  const cache = new WeakMap<Element, Element[]>();

  return (el, rect) => {
    let clips = cache.get(el);
    if (!clips) cache.set(el, (clips = clippingAncestors(el)));

    let { x, y } = rect;
    let right = x + rect.width;
    let bottom = y + rect.height;
    for (const node of clips) {
      const box = node.getBoundingClientRect();
      const left = box.left + node.clientLeft;
      const top = box.top + node.clientTop;
      const maxX = left + (node.clientWidth || box.width);
      const maxY = top + (node.clientHeight || box.height);
      x = cut(x, left, maxX);
      right = cut(right, left, maxX);
      y = cut(y, top, maxY);
      bottom = cut(bottom, top, maxY);
    }

    const width = Math.max(0, right - x);
    const height = Math.max(0, bottom - y);
    return x === rect.x && y === rect.y && width === rect.width && height === rect.height
      ? rect
      : { x, y, width, height };
  };
}
