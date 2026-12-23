# Core concepts

## The spotlight is an SVG cutout

TourKit dims the page with a single SVG path (`fill-rule: evenodd`): the
outer subpath covers the viewport, inner subpaths cut holes around the
highlighted elements. Consequences:

- **Your DOM is never touched** — no classes, no `position: relative`, no
  z-index games. The only exceptions are a temporary `scroll-margin` during
  scrolling and the opt-in [`modal`](#modal-mode) mode.
- Highlighting works inside `transform`/`filter`/`perspective` containers
  (a classic failure mode of z-index-based libraries).
- Clicks pass through the cutout natively — the hole is not painted, so the
  target stays interactive unless you set `disableInteraction`.
- `step.highlight: TargetRef[]` adds extra cutouts to the same overlay.

## Viewport coordinates

All geometry lives in layout-viewport coordinates (`position: fixed` +
`getBoundingClientRect`). Scrolling in any container, window resizes and
element resizes are tracked by one rAF-coalesced auto-updater; the tooltip
and cutout follow the target with zero drift. After a step change, and whenever
a CSS animation or transition starts on the target or an ancestor, the target is
followed frame by frame until it comes to rest — a panel that slides in keeps
its spotlight. What it cannot see is a `transform` set without a transition, or
siblings reordered without any size change: call `tour.refresh()` after those.

Only the **visible part** of a target is lit. A table taller than its scroller
gets a cutout the size of the scroller, and a target scrolled out of its
container gets none, instead of a hole over whatever happens to be there.

::: warning Container caveat
The tour root is `position: fixed`. If you mount it into a custom
`container` that has `transform`/`filter`, fixed positioning becomes relative
to that container and coordinates will be wrong. Keep the default
(`document.body`) unless you know the container is "clean".
:::

## Native modal dialogs

A `<dialog>` opened with `showModal()` is painted in the browser's top layer and
makes the rest of the page inert: no `z-index` gets above it. When a step's
target is inside such a dialog, the tour root moves into the dialog (as a manual
popover where supported, so the dialog's own `transform` and `overflow` do not
affect it) and returns to the page afterwards. The same goes for a floating step
shown while a modal dialog is open. `highlight()` behaves alike.

An explicit `container` switches this off: the root stays where you put it.
Hints are mounted once for the whole page — for markers inside a dialog create a
separate instance with `createHints({ container: dialog, hints })`.

## Placement

`Placement = top | bottom | left | right` (each with optional `-start` /
`-end`) or `center`. The solver works in three passes: **flip** (walk
`placementPrecedence` when the desired side does not fit), **shift** (clamp
into the viewport) and **arrow** (aim at the target center, stay off the
rounded corners). When no side has room — a large card on a phone — the tooltip
docks to the screen edge that covers the target least, without an arrow. Over a
target that fills the screen it stays centered. `start`/`end` are logical and mirror automatically in RTL contexts.

The tooltip anchors to the **spotlight cutout** (target rect +
`overlay.padding`), not to the raw element, so the arrow always points at the
visible frame.

## Scrolling to the target

Before a step is shown, its target is scrolled into view with the native
`scrollIntoView` (`scroll.block`, `scroll.behavior`), unless it is already
comfortably visible (and jumps there without animation under
`prefers-reduced-motion`): inside the viewport by `scroll.padding` vertically, and
not scrolled out of a nested scroller such as a sidebar or a list. Widgets
with `overflow: hidden` (carousels, truncated text) are left alone.

`scroll.padding` is applied through a temporary inline `scroll-margin`. A
larger `scroll-margin` your page declares — typically `scroll-margin-top`
under a sticky header — wins per side, both in the "already visible" check and
in the scroll, and an inline value on the target is restored afterwards.

## Lifecycle and events

The engine is a state machine with a transition queue — a rapid double-click
on “Next” cannot race. All handlers may be async and are awaited.

| Event              | Notes                                                                               |
| ------------------ | ----------------------------------------------------------------------------------- |
| `start`            | after the steps are resolved                                                        |
| `beforeStepChange` | cancellable via `e.cancel()`, both directions                                       |
| `stepChange`       | after the step is rendered                                                          |
| `beforeExit`       | cancellable guard; runs **before** `complete`                                       |
| `complete`         | `reason: "finished" \| "skipped"`; Esc / backdrop click exit **without** completing |
| `exit`             | always last; `{ index, reason }`, where `reason` adds `"exited"` to the above       |

Completion paths: the Done button / `next()` past the last step / programmatic
[`tour.complete()`](/api/) → `"finished"`; the × button → `"skipped"`.

`tour.destroy()` is the synchronous, event-free teardown for frameworks. It
also cancels a `start()` that has not settled yet — `start(); destroy();`
mounts nothing — so React StrictMode's effect → cleanup → effect or a fast
route change cannot leave an orphaned overlay behind. Listeners registered
with `on()` / `once()` are removed; the tour's own bookkeeping (`showOnce`,
`persistProgress`) keeps working, and the same instance can be started again.

## Content safety

Step `title`/`content` render via `textContent` by default — untrusted
strings are inert. Opt in to HTML with `allowHTML: true`, and pair it with a
sanitizer whenever the content is not fully under your control:

```ts
import DOMPurify from "dompurify";

createTour({ allowHTML: true, sanitize: (html) => DOMPurify.sanitize(html), steps });
```

`sanitize` runs on every HTML string just before insertion. It is ignored
while `allowHTML` is off (everything already goes through `textContent`).
Note that the intro.js compatibility adapter enables `allowHTML` by default to
match intro.js behaviour — pass `sanitize` there too.

Or build live DOM with full control:

```ts
{
  target: "#chart",
  content: "",
  renderStep: (ctx, host) => {
    const button = document.createElement("button");
    button.textContent = "Try it";
    host.append(button);
    return () => button.remove(); // cleanup on step change / exit
  },
}
```

## Theming

The default look is light; `theme: "dark"` switches to graphite,
`theme: "auto"` follows `prefers-color-scheme`. Everything is driven by CSS
custom properties on `.tk-root` (`--tk-accent`, `--tk-surface`,
`--tk-overlay-opacity`, `--tk-spotlight-ring`, ...) — override them in your
stylesheet to match your design system. All class names follow BEM
(`tk-tooltip__title`, `tk-button--primary`, ...).

## Modal mode and scroll locking

`modal: true` renders the tooltip with `aria-modal="true"` and makes
everything outside the tour root `inert` (restored on exit). Since `inert`
subtrees cannot receive focus or clicks, the highlighted target is not
interactive in this mode — `advanceOn` will warn and stay off.

`lockScroll: true` freezes page scrolling for the duration of the tour (or of
a single step, via `step.lockScroll`). The scrollbar width is compensated with
padding so the layout does not jump, and the tour's own `scrollIntoView` keeps
working — only the user's scrolling is blocked. A page that reserves the
gutter itself (`scrollbar-gutter: stable`) keeps it under `overflow: hidden`
and gets no extra padding.

Both are deliberate opt-in exceptions to the “never mutate the host DOM” rule;
both restore the previous state exactly on exit.

::: warning Elements added after the tour starts
`inert` is applied to the tour root's siblings once, when the tour mounts.
Toasts or portals appended to `<body>` later stay interactive. Mount such
layers before starting a modal tour, or render them inside the tour container.
:::

::: warning Modal mode with a custom `container`
Only the siblings of the tour root become `inert`. With
`container: someElement`, everything outside that element — a header or a
sidebar next to it — stays interactive. Keep the default container
(`document.body`) for modal tours.
:::
