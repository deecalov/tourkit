import { expect, test, type Page } from "@playwright/test";
import { openPage } from "./dist";

/**
 * Where the spotlight, the tooltip and the markers end up when the host page
 * re-renders, scrolls, animates or opens native dialogs. All of it depends on
 * real layout, the top layer or ResizeObserver, none of which jsdom has.
 *
 * The document is as tall as the viewport and never scrolls: a layout that
 * grows would trigger the ResizeObserver resync and hide a missing watcher.
 */
const FIXED = "<style>html,body{margin:0;height:100%;overflow:hidden}</style>";

/** Bounding box of the painted spotlight outline; `null` when nothing is lit. */
const spotlight = (page: Page) =>
  page.evaluate(() => {
    const ring = document.querySelector<SVGPathElement>(".tk-overlay__ring");
    if (!ring?.getAttribute("d")) return null;
    const { x, y, width, height } = ring.getBBox();
    return { x, y, width, height };
  });

const rectOf = (page: Page, selector: string) =>
  page.evaluate((css) => {
    const { x, y, width, height } = document.querySelector(css)!.getBoundingClientRect();
    return { x, y, width, height };
  }, selector);

const startTour = (page: Page, options: Record<string, unknown>) =>
  page.evaluate(async (input) => {
    await globalThis.TourKit.createTour({ overlay: { transitionMs: 0 }, ...input }).start();
  }, options);

test.describe("spotlight tracking", () => {
  test("a target that leaves the DOM and returns later is spotlighted again", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<div id="host" style="position:absolute;left:100px;top:100px;width:200px;height:50px">
         <button id="t" style="width:100%;height:100%">Target</button></div>`
    );
    await startTour(page, { steps: [{ target: "#t", content: "x" }] });
    await page.waitForTimeout(300);

    const html = await page.evaluate(() => {
      const host = document.getElementById("host")!;
      const markup = host.innerHTML;
      host.innerHTML = "";
      return markup;
    });
    await expect.poll(() => spotlight(page)).toBeNull();
    await page.waitForTimeout(400);
    await page.evaluate((markup) => {
      document.getElementById("host")!.innerHTML = markup;
    }, html);

    await expect.poll(async () => (await spotlight(page))?.x).toBe(92);
  });

  test("the cutout stays inside the scroller that clips the target", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<div id="box" style="position:absolute;top:100px;left:100px;width:300px;height:200px;overflow:auto">
         <div id="t" style="height:500px">Tall</div></div>`
    );
    await startTour(page, { steps: [{ target: "#t", content: "x" }] });

    const lit = (await spotlight(page))!;
    // overlay.padding (8px) around the visible part, nothing beyond it.
    expect(lit.y).toBeGreaterThanOrEqual(92);
    expect(lit.y + lit.height).toBeLessThanOrEqual(308);
    expect(lit.height).toBeGreaterThan(150);
  });

  test("a target scrolled out of its container does not light up its neighbours", async ({
    page,
  }) => {
    await openPage(
      page,
      `${FIXED}<div id="box" style="position:absolute;top:200px;left:100px;width:300px;height:200px;overflow:auto">
         <button id="t" style="display:block;margin-top:20px;height:30px">T</button>
         <div style="height:1000px"></div></div>`
    );
    await startTour(page, { steps: [{ target: "#t", content: "x" }] });
    expect(await spotlight(page)).not.toBeNull();

    await page.evaluate(() => {
      document.getElementById("box")!.scrollTop = 150;
    });
    await expect.poll(() => spotlight(page)).toBeNull();

    await page.evaluate(() => {
      document.getElementById("box")!.scrollTop = 0;
    });
    await expect.poll(async () => (await spotlight(page))?.y).toBe(212);
  });

  test("an absolutely positioned target is not clipped by a static overflow ancestor", async ({
    page,
  }) => {
    await openPage(
      page,
      `${FIXED}<div style="overflow:hidden;width:50px;height:20px">
         <button id="t" style="position:absolute;left:300px;top:200px;width:80px;height:30px">T</button></div>`
    );
    await startTour(page, { steps: [{ target: "#t", content: "x" }] });

    expect(await spotlight(page)).toEqual({ x: 292, y: 192, width: 96, height: 46 });
  });

  test("the spotlight follows a target that slides in with a CSS animation", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<style>
         #panel{position:absolute;left:100px;top:100px;animation:slide .4s}
         @keyframes slide{from{transform:translateX(60px)}}
       </style><div id="host"></div>`
    );
    await page.evaluate(async () => {
      await globalThis.TourKit.createTour({
        overlay: { transitionMs: 0 },
        steps: [
          {
            target: "#t",
            content: "x",
            onBeforeShow: () => {
              document.getElementById("host")!.innerHTML =
                '<div id="panel"><button id="t">Slides in</button></div>';
            },
          },
        ],
      }).start();
    });
    await page.waitForTimeout(600);

    expect((await spotlight(page))!.x).toBeCloseTo((await rectOf(page, "#t")).x - 8, 0);
  });

  test("the spotlight follows a transform transition in the middle of a step", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<button id="t" style="position:absolute;left:100px;top:100px;transition:transform .3s">T</button>`
    );
    await startTour(page, { steps: [{ target: "#t", content: "x" }] });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      document.getElementById("t")!.style.transform = "translateX(200px)";
    });

    await expect.poll(async () => Math.round((await spotlight(page))!.x)).toBe(292);
  });

  test("a selector that matches a hidden element first picks the visible one", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<nav class="menu" style="display:none">Desktop</nav>
       <nav class="menu" style="position:absolute;left:50px;top:80px">Mobile</nav>`
    );
    await startTour(page, { steps: [{ target: ".menu", content: "x" }] });

    expect((await spotlight(page))?.x).toBe(42);
  });

  test("highlight() follows its target through repeated re-renders", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<div id="host"><button class="t" style="position:absolute;left:100px;top:100px">T</button></div>`
    );
    await page.evaluate(() => void globalThis.TourKit.highlight(".t"));

    for (const left of [200, 300, 400]) {
      await page.waitForTimeout(200);
      await page.evaluate((x) => {
        document.getElementById("host")!.innerHTML =
          `<button class="t" style="position:absolute;left:${x}px;top:100px">T</button>`;
      }, left);
      await expect.poll(async () => (await spotlight(page))?.x).toBe(left - 8);
    }
  });
});

test.describe("tooltip placement without room", () => {
  test("a large target on a phone stays mostly uncovered", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openPage(
      page,
      `${FIXED}<div id="t" style="position:absolute;left:10px;top:150px;width:340px;height:330px">Card</div>`
    );
    await startTour(page, {
      steps: [
        {
          target: "#t",
          title: "Title",
          content: "An ordinary explanation of two or three lines, as a real tour would have here.",
        },
      ],
    });

    const target = await rectOf(page, "#t");
    const tip = await rectOf(page, ".tk-tooltip");
    const overlap = Math.max(
      0,
      Math.min(target.y + target.height, tip.y + tip.height) - Math.max(target.y, tip.y)
    );
    expect(overlap / target.height).toBeLessThan(0.15);
    expect(tip.y).toBeGreaterThanOrEqual(8);
    expect(tip.y + tip.height).toBeLessThanOrEqual(632);
  });
});

test.describe("native modal dialogs", () => {
  // A transform on the dialog is the common way to centre one, and it would
  // turn the dialog into the containing block of a plain fixed child.
  const DIALOG = `${FIXED}<button id="outside" style="position:absolute;left:20px;top:20px">Page</button>
    <dialog id="d" style="position:fixed;left:50%;top:50%;margin:0;transform:translate(-50%,-50%);width:300px;height:160px;overflow:auto">
      <button id="t">Inside</button></dialog>`;

  test("a step inside showModal() is lit in place and its buttons work", async ({ page }) => {
    await openPage(page, DIALOG);
    await page.evaluate(() => (document.getElementById("d") as HTMLDialogElement).showModal());
    await startTour(page, {
      steps: [
        { target: "#t", content: "one" },
        { target: "#t", content: "two" },
      ],
    });

    const target = await rectOf(page, "#t");
    expect((await spotlight(page))!.x).toBeCloseTo(target.x - 8, 0);
    expect((await spotlight(page))!.y).toBeCloseTo(target.y - 8, 0);

    // A real click: it fails when the dialog or its backdrop is on top.
    await page.locator(".tk-button--primary").click({ timeout: 3000 });
    await expect(page.locator(".tk-tooltip__content")).toHaveText("two");
  });

  test("a tour walks into a dialog and back out, and survives its closing", async ({ page }) => {
    await openPage(page, DIALOG);
    await startTour(page, {
      steps: [
        { target: "#outside", content: "page" },
        { target: "#t", content: "dialog" },
        { target: "#outside", content: "page again" },
      ],
    });
    await page.evaluate(() => (document.getElementById("d") as HTMLDialogElement).showModal());
    await page.evaluate(() =>
      document.querySelector<HTMLButtonElement>(".tk-button--primary")!.click()
    );
    await expect(page.locator(".tk-tooltip__content")).toHaveText("dialog");

    // The dialog goes away under the step, taking everything inside with it.
    await page.evaluate(() => document.getElementById("d")!.remove());
    await expect(page.locator(".tk-tooltip")).toBeVisible();
    await page.locator(".tk-button--primary").click({ timeout: 3000 });
    await expect(page.locator(".tk-tooltip__content")).toHaveText("page again");
    expect((await spotlight(page))!.x).toBe(12);
  });
});

test.describe("hints", () => {
  const marker = ".tk-hint";

  const renderHints = (page: Page, hints: unknown[]) =>
    page.evaluate((list) => {
      const instance = globalThis.TourKitHints.createHints({ hints: list }).render();
      (globalThis as unknown as Record<string, unknown>)["hints"] = instance;
    }, hints);

  const openHint = (page: Page) =>
    page.evaluate(() => (globalThis as unknown as { hints: HintsHandle }).hints.open(0));

  test("a marker appears once its target is mounted", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<div id="host" style="position:absolute;left:50px;top:50px;width:100px;height:40px"></div>`
    );
    await renderHints(page, [{ target: "#late", content: "x" }]);
    await expect(page.locator(marker)).toBeHidden();
    await page.waitForTimeout(200);

    await page.evaluate(() => {
      document.getElementById("host")!.innerHTML = '<button id="late">Late</button>';
    });
    await expect(page.locator(marker)).toBeVisible();
  });

  test("a marker follows its target through repeated re-renders", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<div id="host"><button class="t" style="position:absolute;left:100px;top:100px;width:50px">T</button></div>`
    );
    await renderHints(page, [{ target: ".t", content: "x", markerPosition: "middle-start" }]);

    for (const left of [200, 300, 400]) {
      await page.waitForTimeout(200);
      await page.evaluate((x) => {
        document.getElementById("host")!.innerHTML =
          `<button class="t" style="position:absolute;left:${x}px;top:100px;width:50px">T</button>`;
      }, left);
      await expect.poll(async () => (await rectOf(page, marker)).x).toBe(left - 9);
    }
  });

  test("a marker hides while its target is scrolled out of a container", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<div id="box" style="position:absolute;top:200px;left:100px;width:300px;height:200px;overflow:auto">
         <div style="height:1000px"><button id="t" style="margin-top:20px">T</button></div></div>`
    );
    await renderHints(page, [{ target: "#t", content: "x" }]);
    await expect(page.locator(marker)).toBeVisible();

    await page.evaluate(() => {
      document.getElementById("box")!.scrollTop = 150;
    });
    await expect(page.locator(marker)).toBeHidden();
    await page.evaluate(() => {
      document.getElementById("box")!.scrollTop = 0;
    });
    await expect(page.locator(marker)).toBeVisible();
  });

  test("open() on a hidden marker anchors to the target, not to the corner", async ({ page }) => {
    await openPage(
      page,
      `${FIXED}<button id="t" style="position:absolute;left:500px;top:300px">T</button>`
    );
    await renderHints(page, [{ target: "#t", content: "x" }]);
    await page.evaluate(() => (globalThis as unknown as { hints: HintsHandle }).hints.hide(0));
    await openHint(page);

    const popover = await rectOf(page, ".tk-hint-popover");
    expect(popover.x).toBeGreaterThan(300);
    expect(popover.y).toBeGreaterThan(300);
  });

  test("a long popover fits a small screen and keeps its button reachable", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 480 });
    await openPage(
      page,
      `${FIXED}<button id="t" style="position:absolute;left:150px;top:200px">T</button>`
    );
    await renderHints(page, [{ target: "#t", content: "Long text about it. ".repeat(80) }]);
    await openHint(page);

    const popover = await rectOf(page, ".tk-hint-popover");
    expect(popover.y).toBeGreaterThanOrEqual(8);
    expect(popover.y + popover.height).toBeLessThanOrEqual(472);
    await page.locator(".tk-hint-popover__button").click({ timeout: 3000 });
    await expect(page.locator(".tk-hint-popover")).toHaveCount(0);
  });
});
