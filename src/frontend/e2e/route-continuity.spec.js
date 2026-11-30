import { expect, test } from "@playwright/test";
import { createUser, login, selectNavMenuItem } from "./helpers";

// Observe real Chromium transitions without replacing their execution or timing.
async function observeTransitions(page) {
  await page.addInitScript(() => {
    window.routeTransitions = [];
    window.liveRouteFades = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (this.id === "main-content") window.liveRouteFades.push({ keyframes, options });
      return animate.call(this, keyframes, options);
    };
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (options) => {
      const entry = { types: options.types };
      window.routeTransitions.push(entry);
      const transition = start(options);
      transition.ready.then(
        () => {
          entry.animations = document
            .getAnimations()
            .filter(({ effect }) => effect.pseudoElement?.startsWith("::view-transition"))
            .map(({ animationName, effect }) => ({
              name: animationName,
              pseudo: effect.pseudoElement,
              duration: effect.getTiming().duration,
              properties: [...new Set(effect.getKeyframes().flatMap(Object.keys))],
            }));
        },
        (reason) => {
          entry.error = String(reason);
        },
      );
      entry.frames = [];
      function sample() {
        if (entry.finished) return;
        const main = document.querySelector("main");
        const header = document.querySelector("header");
        const root = document.documentElement;
        const incoming = entry.animations?.find(
          ({ pseudo }) => pseudo.startsWith("::view-transition-new(") && !pseudo.endsWith("(root)"),
        );
        const group =
          incoming && getComputedStyle(root, incoming.pseudo.replace("-new(", "-group("));
        if (group && group.transform !== "none") {
          const rect = (element) => {
            const { x, y, width } = element.getBoundingClientRect();
            return [x, y, width];
          };
          entry.frames.push({
            group: [group.transform, group.top, group.left, group.width],
            header: rect(header),
            main: rect(main),
            overflow: root.scrollWidth - root.clientWidth,
            y: scrollY,
          });
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
      transition.finished.then(
        () => {
          entry.finished = true;
        },
        () => {
          entry.finished = true;
        },
      );
      return transition;
    };
  });
}

async function expectFade(page, count, { live = false } = {}) {
  const classic = await page.evaluate(() => innerWidth > document.documentElement.clientWidth);
  if (classic || live) {
    await expect
      .poll(() =>
        page.evaluate(() => window.routeTransitions.length + window.liveRouteFades.length),
      )
      .toBe(count);
    const fade = await page.evaluate(() => window.liveRouteFades.at(-1));
    expect(fade).toEqual({
      keyframes: [{ opacity: 0 }, { opacity: 1 }],
      options: { duration: 160, easing: "ease-out" },
    });
    return;
  }
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.liveRouteFades.length +
          window.routeTransitions.filter(({ finished }) => finished).length,
      ),
    )
    .toBe(count);
  const entry = await page.evaluate(() => window.routeTransitions.at(-1));
  expect(entry.error).toBeUndefined();
  expect(entry.types).toEqual(["shell-navigation"]);
  expect(entry.frames.length).toBeGreaterThan(1);
  expect(
    entry.frames.every((frame) => JSON.stringify(frame) === JSON.stringify(entry.frames[0])),
  ).toBe(true);
  expect(entry.frames[0]).toMatchObject({ overflow: 0, y: 0 });
  const visibleAnimations = entry.animations.filter(({ duration }) => duration > 0);
  expect(visibleAnimations).toHaveLength(2);
  expect(visibleAnimations.map(({ pseudo }) => pseudo)).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/^::view-transition-old\((?!root\))/),
      expect.stringMatching(/^::view-transition-new\((?!root\))/),
    ]),
  );
  for (const animation of visibleAnimations) {
    expect(animation.name).toBe("shell-route-fade");
    expect(animation.duration).toBe(160);
    expect(animation.properties).toContain("opacity");
    expect(animation.properties).not.toContain("transform");
  }
}

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 720 },
]) {
  test(`shared nav, canvas and content-only fades at ${viewport.width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    await observeTransitions(page);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await login(page, await createUser(request));
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    const banner = page.getByRole("banner");
    const nav = banner.getByRole("navigation", { name: "Primary" });
    const bell = banner.getByRole("button", { name: /^Notifications/ });
    const original = await banner.evaluate((header) => {
      window.originalHeader = header;
      window.originalBell = header.querySelector('[aria-label^="Notifications"]');
      const main = document.querySelector("main");
      return {
        color: getComputedStyle(main.parentElement).backgroundColor,
        height: header.getBoundingClientRect().height,
        width: main.getBoundingClientRect().width,
      };
    });

    async function expectRoute(path, title, active = title) {
      await expect(page).toHaveURL(path);
      const main = page.getByRole("main");
      await expect(main).toHaveCount(1);
      await expect(main.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(banner).toHaveCount(1);
      const activeLink = nav.getByRole("link", { name: active, exact: true });
      await expect(activeLink).toHaveAttribute("aria-current", "page");
      expect(
        await activeLink.evaluate((link) => getComputedStyle(link, "::after").backgroundColor),
      ).not.toBe("rgba(0, 0, 0, 0)");
      await expect(bell).toBeInViewport();
      await expect(banner.getByRole("button", { name: "Menu", exact: true })).toBeInViewport();
      expect(
        await banner.evaluate((header) => {
          const main = document.querySelector("main");
          return {
            sameHeader: header === window.originalHeader,
            sameBell: header.querySelector('[aria-label^="Notifications"]') === window.originalBell,
            color: getComputedStyle(main.parentElement).backgroundColor,
            height: header.getBoundingClientRect().height,
            width: main.getBoundingClientRect().width,
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          };
        }),
      ).toEqual({ ...original, sameHeader: true, sameBell: true, overflow: false });
    }

    await expectRoute("/dashboard", "Dashboard", "CareerConnect dashboard");
    expect(await page.evaluate(() => window.routeTransitions)).toEqual([]);
    await page.getByRole("button", { name: "View analytics" }).click();
    await expectRoute("/analytics", "Analytics");
    await expectFade(page, 1);
    await nav.getByRole("link", { name: "Browse Jobs", exact: true }).click();
    await expectRoute("/jobs", "Browse jobs", "Browse Jobs");
    await expectFade(page, 2, { live: true });
    await expect(page.getByRole("form", { name: "Search job postings" })).toBeVisible();
    await page.goBack();
    await expectRoute("/analytics", "Analytics");
    await expectFade(page, 3, { live: true });
    await page.goForward();
    await expectRoute("/jobs", "Browse jobs", "Browse Jobs");
    await expectFade(page, 4, { live: true });
    await selectNavMenuItem(page, "Saved Jobs");
    await expect(page.getByRole("heading", { name: "Saved jobs", exact: true })).toBeVisible();
    await expectFade(page, 5);
    await selectNavMenuItem(page, "Interview Prep");
    await expect(page.getByRole("heading", { name: "Interview Prep", exact: true })).toBeVisible();
    await expectFade(page, 6);
    await banner.getByRole("link", { name: "CareerConnect dashboard", exact: true }).click();
    await expectRoute("/dashboard", "Dashboard", "CareerConnect dashboard");
    await expectFade(page, 7);
    await selectNavMenuItem(page, "Log out");
    await expect(page).toHaveURL("/login");
    expect(
      await page.evaluate(() => window.routeTransitions.length + window.liveRouteFades.length),
    ).toBe(7);
  });
}

test("compact menu supports keyboard, current location and native modified clicks", async ({
  page,
  request,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await login(page, await createUser(request));
  const nav = page.getByRole("navigation", { name: "Primary" });
  const trigger = nav.getByRole("button", { name: "Menu", exact: true });
  await expect(nav.getByRole("link")).toHaveText(["CareerConnect", "Browse Jobs", "Analytics"]);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Menu", exact: true });
  const saved = menu.getByRole("menuitem", { name: "Saved Jobs", exact: true });
  await expect(saved).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Interview Prep" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.press("ArrowDown");
  const [newTab] = await Promise.all([
    context.waitForEvent("page"),
    saved.click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await expect(newTab).toHaveURL("/saved");
  await expect(page).toHaveURL("/dashboard");
  await newTab.close();
  await page.bringToFront();
  // Returning focus from the new tab can close the menu after the tab closes.
  // Explicitly start the same-tab keyboard path with a closed menu.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await trigger.press("ArrowDown");
  await expect(saved).toBeFocused();
  await saved.press("Enter");
  await expect(page).toHaveURL("/saved");
  await expect(trigger).toHaveAttribute("data-current", "true");
  await trigger.press("ArrowDown");
  await expect(saved).toHaveAttribute("aria-current", "page");
  expect(
    await menu.evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth;
    }),
  ).toBe(true);
});

test("history restores scroll and signed-in root resolves to dashboard", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await observeTransitions(page);
  await login(page, await createUser(request));
  await page.goto("/");
  await expect(page).toHaveURL("/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("link", { name: "Analytics", exact: true }).click();
  await expectFade(page, 1);
  await expect(page.getByText("No salary data", { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 450));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(450);
  // Trigger navigation without Playwright scrolling the (offscreen) header into view first.
  await nav
    .getByRole("link", { name: "Browse Jobs", exact: true })
    .evaluate((link) => link.click());
  await expect(page.getByRole("heading", { name: "Browse jobs", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(450);
  expect(
    await page.evaluate(() => window.routeTransitions.length + window.liveRouteFades.length),
  ).toBe(2);
});

for (const fallback of ["reduced motion", "unsupported browser"]) {
  test(`navigation without native animation: ${fallback}`, async ({ page, request }) => {
    if (fallback === "reduced motion") {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await observeTransitions(page);
    } else {
      await page.addInitScript(() => {
        document.startViewTransition = undefined;
      });
    }
    await login(page, await createUser(request));
    const header = page.getByRole("banner");
    const nav = header.getByRole("navigation", { name: "Primary" });
    await nav.getByRole("link", { name: "Analytics", exact: true }).click();
    await expect(page).toHaveURL("/analytics");
    await nav.getByRole("link", { name: "Browse Jobs", exact: true }).click();
    await expect(page).toHaveURL("/jobs");
    await expect(page.getByRole("heading", { name: "Browse jobs", exact: true })).toBeVisible();
    expect(
      await page.evaluate(() =>
        document.getAnimations().filter((a) => a.effect?.target?.id === "main-content"),
      ),
    ).toEqual([]);
    if (fallback === "reduced motion") {
      expect(await page.evaluate(() => window.routeTransitions)).toEqual([]);
      expect(await page.evaluate(() => window.liveRouteFades)).toEqual([]);
    }
  });
}
