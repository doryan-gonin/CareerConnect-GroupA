import { expect, test } from "@playwright/test";
import { createJob, createUser, login } from "./helpers.js";

const storageKey = "careerconnect.appearance.v1";
const palettes = [
  ["CareerConnect Plum", "plum"],
  ["Harbor Blue", "harbor"],
  ["Terracotta", "clay"],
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
  ["muted-foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "popover"],
  ["muted-foreground", "muted"],
  ["primary", "background"],
  ["primary", "card"],
  ["primary", "accent"],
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
  ["input", "control"],
  ["input", "popover"],
  ["selection-border", "secondary"],
  ["selection-border", "accent"],
  ["success-border", "success-surface"],
  ["destructive-border", "destructive-surface"],
];

test("keyboard picker keeps palette and mode independent and follows the OS only in System", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  await createJob(request, recruiter, { title: "Appearance Test Engineer" });
  await login(page, candidate);
  await expectAppearance(page, "plum", "system", "light");

  const trigger = page.getByRole("button", { name: "Appearance", exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(option(page, "CareerConnect Plum")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(option(page, "Harbor Blue")).toBeChecked();
  await expectAppearance(page, "harbor", "system", "light");
  await page.keyboard.press("Tab");
  await expect(option(page, "System")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(option(page, "Dark")).toBeChecked();
  await expectAppearance(page, "harbor", "dark", "dark");
  await page.keyboard.press("Escape");
  await expect(picker(page)).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(
    page.getByRole("button", { name: "Appearance Test Engineer", exact: true }),
  ).toBeVisible();
  const title = await page.title();
  expect(title).not.toBe("");
  await page.reload();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page).toHaveTitle(title);
  await expectAppearance(page, "harbor", "dark", "dark");

  await openPicker(page);
  await choose(page, "Terracotta");
  await expectAppearance(page, "clay", "dark", "dark");
  await choose(page, "Light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectAppearance(page, "clay", "light", "light");
  await choose(page, "System");
  await expectAppearance(page, "clay", "system", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expectAppearance(page, "clay", "system", "light");
  await picker(page).getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expectAppearance(page, "clay", "system", "light");
});

test("saved palette and mode color the canvas without the application module", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(
    ({ key }) => {
      localStorage.setItem(key, JSON.stringify({ palette: "harbor", mode: "dark" }));
    },
    { key: storageKey },
  );
  await page.route("**/src/main.tsx", (route) => route.abort());
  await page.goto("/login");
  await expectAppearance(page, "harbor", "dark", "dark");
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(15, 27, 41)");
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
  await expectAppearance(page, "plum", "system", "dark");
  await openPicker(page);
  await choose(page, "Harbor Blue");
  await choose(page, "Light");
  await expectAppearance(page, "harbor", "light", "light");
  await expect(picker(page).getByRole("status")).toContainText("until you reload");
  await picker(page).getByRole("button", { name: "Done" }).click();
  await page.getByRole("link", { name: "Sign up", exact: true }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expectAppearance(page, "harbor", "light", "light");
  await page.reload();
  await expectAppearance(page, "plum", "system", "dark");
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
  await expectAppearance(page, "plum", "light", "light");
});

test("malformed JSON falls back to device settings", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(({ key }) => localStorage.setItem(key, "{bad-json"), {
    key: storageKey,
  });
  await page.goto("/login");
  await expectAppearance(page, "plum", "system", "dark");
});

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
