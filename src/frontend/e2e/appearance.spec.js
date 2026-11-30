import { expect, test } from "@playwright/test";
import { createJob, createUser, login, selectNavMenuItem } from "./helpers.js";

const storageKey = "careerconnect.appearance.v1";
const palettes = [
  ["Juniper", "juniper"],
  ["Slate Navy", "graphite"],
  ["Brass", "brass"],
];

function picker(page) {
  return page.getByRole("dialog", { name: "Appearance" });
}

async function openPicker(page) {
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(picker(page)).toBeVisible();
}

function option(page, name) {
  return picker(page).getByRole("radio", { name, exact: true });
}

// Base UI renders the radio separately from the full clickable row.
async function choose(page, label) {
  await picker(page).getByText(label, { exact: true }).click();
  await expect(option(page, label)).toBeChecked();
}

async function expectAppearance(page, palette, mode, scheme) {
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-palette", palette);
  await expect(root).toHaveAttribute("data-appearance-mode", mode);
  await expect(root).toHaveCSS("color-scheme", scheme);
}

async function expectNoHorizontalOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
}

function contrast(a, b) {
  function luminance(hex) {
    const normalized = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, (digit) => digit + digit) : hex;
    if (!/^#[0-9a-f]{6}$/i.test(normalized)) throw new Error(`Expected an sRGB hex color: ${hex}`);
    return [1, 3, 5].reduce((sum, index, channel) => {
      const value = Number.parseInt(normalized.slice(index, index + 2), 16) / 255;
      const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      return sum + [0.2126, 0.7152, 0.0722][channel] * linear;
    }, 0);
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const textPairs = [
  ["foreground", "background"],
  ["foreground", "card"],
  ["foreground", "popover"],
  ["foreground", "secondary"],
  ["foreground", "accent"],
  ["foreground", "control"],
  ["background", "foreground"], // Analytics tooltip uses inverse text.
  ["muted-foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "popover"],
  ["muted-foreground", "muted"],
  ["muted-foreground", "control"],
  ["muted-foreground", "accent"],
  ["primary", "background"],
  ["primary", "card"],
  ["primary", "accent"],
  ["primary", "secondary"],
  ["primary", "popover"],
  ["primary-hover", "card"],
  ["primary-hover", "muted"],
  ["primary-foreground", "primary"],
  ["primary-foreground", "primary-hover"],
  ["secondary-foreground", "secondary"],
  ["accent-foreground", "accent"],
  ["disabled-foreground", "disabled"],
  ["info", "info-surface"],
  ["warning", "warning-surface"],
  ["interview", "interview-surface"],
  ["success", "card"],
  ["success", "success-surface"],
  ["success", "success-hover"],
  ["destructive", "card"],
  ["destructive", "destructive-surface"],
  ["destructive", "destructive-hover"],
];
const nonTextPairs = [
  ["ring", "background"],
  ["ring", "card"],
  ["ring", "popover"],
  ["ring", "accent"],
  ["ring", "secondary"],
  ["ring", "control"],
  ["input", "control"],
  ["input", "popover"],
  ["input", "accent"],
  ["input", "card"],
  ["input", "background"],
  ["input", "muted"], // Salary range band edge against the rail.
  ["primary", "muted"], // Average marker against the rail.
  ["control-hover", "accent"],
  ["chart-1", "card"],
  ["primary-hover", "card"], // Hovered analytics bars use an opaque color, not alpha.
  ["selection-border", "secondary"],
  ["selection-border", "accent"],
  ["success-border", "success-surface"],
  ["destructive-border", "destructive-surface"],
  ["destructive-border", "destructive-hover"],
  ["success-border", "success-hover"],
];

test("keyboard picker keeps palette and mode independent and follows the OS only in System", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter);
  await login(page, candidate);
  await expectAppearance(page, "juniper", "system", "light");

  const trigger = page.getByRole("button", { name: "Appearance", exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(option(page, "Juniper")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(option(page, "Slate Navy")).toBeChecked();
  await expectAppearance(page, "graphite", "system", "light");
  await page.keyboard.press("Tab");
  await expect(option(page, "System")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(option(page, "Dark")).toBeChecked();
  await expectAppearance(page, "graphite", "dark", "dark");
  await page.keyboard.press("Escape");
  await expect(picker(page)).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByRole("button", { name: job.title, exact: true })).toBeVisible();
  const title = await page.title();
  expect(title).toBe("CareerConnect Beta");
  await page.reload();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page).toHaveTitle(title);
  await expectAppearance(page, "graphite", "dark", "dark");

  await openPicker(page);
  await choose(page, "Brass");
  await expectAppearance(page, "brass", "dark", "dark");
  await choose(page, "Light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectAppearance(page, "brass", "light", "light");
  await choose(page, "System");
  await expectAppearance(page, "brass", "system", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expectAppearance(page, "brass", "system", "light");
  await picker(page).getByRole("button", { name: "Done" }).click();
  await selectNavMenuItem(page, "Log out");
  await expect(page).toHaveURL(/\/login$/);
  await expectAppearance(page, "brass", "system", "light");
});

for (const width of [320, 390]) {
  test(`one keyboard-accessible Appearance control stays in the compact ${width}px navbar`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 680 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await login(page, await createUser(request));
    const navbar = page.getByRole("navigation", { name: "Primary", exact: true });
    const trigger = page.getByRole("button", { name: "Appearance", exact: true });
    await expect(trigger).toHaveCount(1);
    await expect(navbar.getByRole("button", { name: "Appearance", exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await trigger.press("Enter");
    await expect(option(page, "Juniper")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(option(page, "Slate Navy")).toBeChecked();
    await page.keyboard.press("Tab");
    await expect(option(page, "System")).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expectAppearance(page, "graphite", "dark", "dark");
    await expectNoHorizontalOverflow(page);
    const bounds = await picker(page).boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await navbar.getByRole("link", { name: "Browse Jobs", exact: true }).click();
    await expect(page).toHaveURL(/\/jobs$/);
    await expect(navbar.getByRole("link", { name: "Browse Jobs", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(trigger).toHaveCount(1);
    await page.reload();
    await expectAppearance(page, "graphite", "dark", "dark");
    await expectNoHorizontalOverflow(page);
  });
}

test("saved palette and mode color the canvas without the application module", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(
    ({ key }) => {
      localStorage.setItem(key, JSON.stringify({ palette: "graphite", mode: "dark" }));
    },
    { key: storageKey },
  );
  await page.route("**/src/main.tsx", (route) => route.abort());
  await page.goto("/login");
  await expectAppearance(page, "graphite", "dark", "dark");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(23, 27, 33)");
  await expect(page.locator("#root")).toBeEmpty();
});

test("blocked storage leaves a usable per-page appearance and reset on reload", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  await page.goto("/login");
  await expectAppearance(page, "juniper", "system", "dark");
  await openPicker(page);
  await choose(page, "Slate Navy");
  await choose(page, "Light");
  await expectAppearance(page, "graphite", "light", "light");
  await expect(picker(page).getByRole("status")).toContainText("until you reload");
  await picker(page).getByRole("button", { name: "Done" }).click();
  await page.getByRole("link", { name: "Sign up", exact: true }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expectAppearance(page, "graphite", "light", "light");
  await page.reload();
  await expectAppearance(page, "juniper", "system", "dark");
  await expect(page.getByRole("button", { name: "Appearance" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("invalid saved values fall back individually", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(
    ({ key }) => {
      localStorage.setItem(key, JSON.stringify({ palette: "constructor", mode: "light" }));
    },
    { key: storageKey },
  );
  await page.goto("/login");
  await expectAppearance(page, "juniper", "light", "light");
});

test("malformed JSON falls back to device settings", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(({ key }) => localStorage.setItem(key, "{bad-json"), {
    key: storageKey,
  });
  await page.goto("/login");
  await expectAppearance(page, "juniper", "system", "dark");
});

for (const mode of ["light", "dark", "system"]) {
  test(`retired Plum falls back before paint and preserves ${mode}`, async ({ page }) => {
    const scheme = mode === "light" ? "light" : "dark";
    await page.emulateMedia({ colorScheme: mode === "dark" ? "light" : "dark" });
    await page.addInitScript(
      ({ key, mode }) => localStorage.setItem(key, JSON.stringify({ palette: "plum", mode })),
      { key: storageKey, mode },
    );
    const stopApp = (route) => route.abort();
    await page.route("**/src/main.tsx", stopApp);
    await page.goto("/login");
    await expectAppearance(page, "juniper", mode, scheme);
    await expect(page.locator("html")).toHaveCSS(
      "background-color",
      scheme === "dark" ? "rgb(20, 26, 24)" : "rgb(238, 241, 240)",
    );
    await page.unroute("**/src/main.tsx", stopApp);
    await page.reload();
    await openPicker(page);
    await expect(picker(page).getByRole("radio", { name: /plum/i })).toHaveCount(0);
    await expect(option(page, "Juniper")).toBeChecked();
    await expect(option(page, mode[0].toUpperCase() + mode.slice(1))).toBeChecked();
  });
}

test("all six palette/mode variants have contrast and a usable picker at 320 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/signup");
  await expectNoHorizontalOverflow(page);
  await openPicker(page);

  const signature = new Set();
  const pairs = [...textPairs, ...nonTextPairs];
  for (const mode of ["Light", "Dark"]) {
    await choose(page, mode);
    for (const [label, palette] of palettes) {
      await choose(page, label);
      await expectAppearance(page, palette, mode.toLowerCase(), mode.toLowerCase());
      await expectNoHorizontalOverflow(page);
      const bounds = await picker(page).boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(640);
      const colors = await page.evaluate(
        (tokens) => {
          const computed = getComputedStyle(document.documentElement);
          return Object.fromEntries(
            tokens.map((token) => [token, computed.getPropertyValue(`--${token}`).trim()]),
          );
        },
        [...new Set(pairs.flat())],
      );
      signature.add(`${colors.background}/${colors.primary}`);
      for (const [fg, bg] of textPairs) {
        expect(
          contrast(colors[fg], colors[bg]),
          `${palette} ${mode}, ${fg} on ${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      for (const [fg, bg] of nonTextPairs) {
        expect(
          contrast(colors[fg], colors[bg]),
          `${palette} ${mode}, ${fg} on ${bg}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  }
  expect(signature.size).toBe(6);
});
