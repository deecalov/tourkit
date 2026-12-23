import { caf, raf } from "../ui/dom";

/**
 * Watches the document for elements being mounted (and, with `attributes`,
 * un-hidden through `style` / `class` / `hidden`). Bursts of mutations are
 * coalesced into one callback per frame. Meant for the time something is
 * missing — it is too broad to keep running once everything is found.
 *
 * Returns a stop function.
 */
export function watchDom(
  scope: Node | undefined,
  callback: () => void,
  attributes = true
): () => void {
  if (typeof MutationObserver === "undefined") return () => {};

  let frame = 0;
  const observer = new MutationObserver(() => {
    if (frame) return;
    frame = raf(() => {
      frame = 0;
      callback();
    });
  });
  const options: MutationObserverInit = { childList: true, subtree: true };
  if (attributes) options.attributeFilter = ["style", "class", "hidden"];

  observer.observe(document.body, options);
  // `subtree` on document.body stops at the shadow boundary, so a scoped
  // ShadowRoot (or detached subtree) must be observed directly as well.
  if (scope && scope !== document && !document.body.contains(scope)) {
    observer.observe(scope, options);
  }

  return () => {
    observer.disconnect();
    if (frame) caf(frame);
  };
}
