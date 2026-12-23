import { parentOf } from "../geometry/clip";
import { activeElement } from "./focus";

/** A `<dialog>` opened with `showModal()`: in the top layer, the rest of the page inert. */
function isModalDialog(el: Element | null): el is HTMLDialogElement {
  if (typeof HTMLDialogElement === "undefined" || !(el instanceof HTMLDialogElement)) return false;
  try {
    return el.isConnected && el.matches(":modal");
  } catch {
    return false; // no `:modal` support (browsers before 2022, jsdom)
  }
}

function modalAround(el: Element | null): HTMLDialogElement | null {
  for (let node = el; node; node = parentOf(node)) {
    if (isModalDialog(node)) return node;
  }
  return null;
}

/** The modal dialog the user is in: the focused one, else the last in the document. */
function currentModal(): HTMLDialogElement | null {
  return (
    modalAround(activeElement()) ??
    Array.from(document.querySelectorAll("dialog[open]")).reverse().find(isModalDialog) ??
    null
  );
}

export interface RootHost {
  /**
   * Moves the root to where the target (or, without one, a floating step) can
   * be seen and clicked. Returns true when it moved, which drops focus.
   */
  place(target: Element | null): boolean;
  /** The dialog the root lives in was closed or removed underneath it. */
  isStranded(): boolean;
}

/**
 * Mounts a TourKit root and keeps it reachable.
 *
 * No z-index beats a native modal dialog: it is painted in the top layer and
 * makes everything outside it inert, so a root in `<body>` would be covered
 * and unclickable. For a target inside such a dialog the root moves into it —
 * and, where supported, becomes a manual popover: that puts it in the top
 * layer itself, free of the dialog's `overflow` and `transform`.
 *
 * An explicit `container` is the caller's decision and is never overridden.
 */
export function mountRoot(root: HTMLElement, container?: Element): RootHost {
  let dialog: HTMLDialogElement | null = null;
  (container ?? document.body).append(root);

  return {
    place(target) {
      if (container) return false;
      const next = target ? modalAround(target) : currentModal();
      if (next === dialog) return false;

      dialog = next;
      root.removeAttribute("popover");
      (dialog ?? document.body).append(root);
      if (dialog && typeof root.showPopover === "function") {
        root.setAttribute("popover", "manual");
        root.showPopover();
      }
      return true;
    },
    isStranded: () => dialog !== null && !isModalDialog(dialog),
  };
}
