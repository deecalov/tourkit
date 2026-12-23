/**
 * Shapes of the objects the demo page and the IIFE bundles put on `window`,
 * so `page.evaluate` bodies stay type-checked without casting.
 */
interface TourHandle {
  start: (options?: { replace?: boolean }) => Promise<boolean>;
  exit: (force?: boolean) => Promise<boolean>;
  next: () => Promise<void>;
  destroy: () => void;
  readonly isActive: boolean;
}

interface HintsHandle {
  render: () => HintsHandle;
  open: (index: number, options?: { scroll?: boolean }) => void;
  hide: (index: number) => void;
}

declare var TourKit: {
  createTour: (options: unknown) => TourHandle;
  highlight: (target: string, options?: unknown) => { destroy: () => void };
};

declare var TourKitHints: {
  createHints: (options: unknown) => HintsHandle;
};

declare var TourKitDemo: {
  createTour: (options: unknown) => TourHandle;
  injectStyles: (options?: unknown) => () => void;
};
