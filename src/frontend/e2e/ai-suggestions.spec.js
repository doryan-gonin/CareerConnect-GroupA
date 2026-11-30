import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { API, createJob, createUser, login } from "./helpers";

const isJobSearch = (request) =>
  request.method() === "GET" && new URL(request.url()).pathname === "/api/jobs";

async function expectSearch(page, action, expectedParams) {
  const responsePromise = page.waitForResponse((response) => isJobSearch(response.request()));
  await action();
  const response = await responsePromise;
  expect(response.ok()).toBeTruthy();
  const params = new URL(response.url()).searchParams;
  expect(Object.fromEntries(params)).toMatchObject(expectedParams);
  expect(params.has("refresh_suggestions")).toBe(false);
  await expect(page.getByRole("region", { name: "Job results" })).toHaveAttribute(
    "aria-busy",
    "false",
  );
}

async function chooseFilter(page, name, option) {
  await page.getByRole("combobox", { name, exact: true }).press("Enter");
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("candidate reuses suggestions until explicitly regenerating them", async ({
  page,
  request,
}) => {
  const recruiter = await createUser(request, true);
  const keyword = `Cache ${randomUUID().slice(0, 8)}`;
  for (let index = 1; index <= 21; index++) {
    await createJob(request, recruiter, { title: `${keyword} Engineer ${index}` });
  }

  const regenerations = [];
  page.on("request", (candidateRequest) => {
    if (candidateRequest.url() === `${API}/jobs/suggestions/refresh`) {
      regenerations.push(candidateRequest.method());
    }
  });

  await login(page, await createUser(request));
  await expectSearch(
    page,
    () => page.getByRole("link", { name: "Browse Jobs", exact: true }).click(),
    {},
  );
  const toggle = page.getByRole("button", { name: "AI suggested", exact: true });
  const suggestionsMenu = page.getByRole("button", { name: "AI suggestions", exact: true });
  const regenerate = page.getByRole("menuitem", { name: "Regenerate suggestions", exact: true });
  await expect(suggestionsMenu).toHaveCount(0);
  await page.getByLabel("Keyword", { exact: true }).fill(keyword);
  await expectSearch(page, () => toggle.click(), { ai_suggested: "true", keyword, page: "1" });
  await expect(suggestionsMenu).toHaveAttribute("aria-expanded", "false");
  await expect(regenerate).toHaveCount(0);

  const newest = await createJob(request, recruiter, { title: `${keyword} Newest Engineer` });
  await expectSearch(page, () => toggle.click(), { keyword, page: "1" });
  await expect(suggestionsMenu).toHaveCount(0);
  await expect(page.getByRole("heading", { name: newest.title, exact: true })).toBeVisible();
  await expectSearch(page, () => toggle.click(), { ai_suggested: "true", keyword, page: "1" });
  await expect(page.getByRole("heading", { name: newest.title, exact: true })).toHaveCount(0);

  await expectSearch(page, () => toggle.click(), { keyword, page: "1" });
  await expectSearch(page, () => chooseFilter(page, "Sort by", "Best AI match"), {
    ai_suggested: "true",
    keyword,
    sort_by: "suggestion",
    page: "1",
  });
  await expectSearch(page, () => page.getByRole("button", { name: "Next", exact: true }).click(), {
    ai_suggested: "true",
    keyword,
    sort_by: "suggestion",
    page: "2",
  });
  expect(regenerations).toEqual([]);

  // Pause the request so the disabled state can be checked without timing the real backend.
  const gate = Promise.withResolvers();
  await page.route(`${API}/jobs/suggestions/refresh`, async (route) => {
    await gate.promise;
    await route.continue();
  });
  const refreshed = page.waitForResponse(`${API}/jobs/suggestions/refresh`);
  const reloaded = page.waitForResponse((response) => isJobSearch(response.request()));
  await suggestionsMenu.press("ArrowDown");
  await expect(regenerate).toBeFocused();
  await page.keyboard.press("Enter");
  try {
    await expect(suggestionsMenu).toBeFocused();
    await expect(page.getByRole("status").getByText("Regenerating suggestions…")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(regenerate).toBeDisabled();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(suggestionsMenu).toBeFocused();
  } finally {
    gate.resolve();
  }
  expect((await refreshed).ok()).toBeTruthy();
  const reload = await reloaded;
  expect(reload.ok()).toBeTruthy();
  expect(Object.fromEntries(new URL(reload.url()).searchParams)).toEqual({
    ai_suggested: "true",
    keyword,
    sort_by: "suggestion",
    sort_order: "desc",
    page: "1",
  });
  await expect(suggestionsMenu).toBeFocused();
  await expect(page.getByRole("heading", { name: newest.title, exact: true })).toBeVisible();

  await expectSearch(page, () => chooseFilter(page, "Category", "Software Engineering"), {
    ai_suggested: "true",
    category: "Software Engineering",
    keyword,
    sort_by: "suggestion",
    page: "1",
  });
  await expectSearch(page, () => page.getByRole("button", { name: "Next", exact: true }).click(), {
    ai_suggested: "true",
    category: "Software Engineering",
    keyword,
    sort_by: "suggestion",
    page: "2",
  });
  expect(regenerations).toEqual(["POST"]);
});

test("regeneration errors leave cached results in place", async ({ page, request }) => {
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter);
  await login(page, await createUser(request));
  await expectSearch(page, () => page.goto("/jobs"), {});
  await page.getByLabel("Keyword", { exact: true }).fill(job.title);
  await expectSearch(
    page,
    () => page.getByRole("button", { name: "AI suggested", exact: true }).click(),
    { ai_suggested: "true", keyword: job.title, page: "1" },
  );
  const result = page.getByRole("heading", { name: job.title, exact: true });
  await expect(result).toBeVisible();

  await page.route(
    `${API}/jobs/suggestions/refresh`,
    (route) => route.fulfill({ status: 503, json: { detail: "Couldn’t refresh the cache." } }),
    { times: 1 },
  );
  const suggestionsMenu = page.getByRole("button", { name: "AI suggestions", exact: true });
  const regenerate = page.getByRole("menuitem", { name: "Regenerate suggestions", exact: true });
  await suggestionsMenu.click();
  await regenerate.click();
  await expect(page.getByRole("alert").getByText("Couldn’t refresh the cache.")).toBeVisible();
  await expect(result).toBeVisible();

  await suggestionsMenu.click();
  await expect(regenerate).toBeEnabled();
  await expectSearch(page, () => regenerate.click(), {
    ai_suggested: "true",
    keyword: job.title,
    page: "1",
  });
  await expect(page.getByRole("alert").getByText("Couldn’t refresh the cache.")).toHaveCount(0);
  await expect(result).toBeVisible();
});

for (const width of [320, 390]) {
  test.describe(`${width}px touch viewport`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true });

    test("AI suggestions menu fits and opens by tap", async ({ page, request }) => {
      const recruiter = await createUser(request, true);
      const job = await createJob(request, recruiter);
      await login(page, await createUser(request));
      await expectSearch(page, () => page.goto("/jobs"), {});
      await page.getByLabel("Keyword", { exact: true }).fill(job.title);
      await expectSearch(
        page,
        () => page.getByRole("button", { name: "AI suggested", exact: true }).tap(),
        { ai_suggested: "true", keyword: job.title },
      );
      const trigger = page.getByRole("button", { name: "AI suggestions", exact: true });
      const item = page.getByRole("menuitem", { name: "Regenerate suggestions", exact: true });
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await expect(item).toHaveCount(0);
      await trigger.tap();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await expect(item).toBeEnabled();
      const box = await item.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      const refreshed = page.waitForResponse(`${API}/jobs/suggestions/refresh`);
      await expectSearch(page, () => item.tap(), { ai_suggested: "true", keyword: job.title });
      expect((await refreshed).request().method()).toBe("POST");
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
    });
  });
}

test("recruiters do not see AI suggestion controls", async ({ page, request }) => {
  await login(page, await createUser(request, true));
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { name: "Job results", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "AI suggested", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "AI suggestions", exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Sort by", exact: true }).press("Enter");
  await expect(page.getByRole("option", { name: "Newest first", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Best AI match", exact: true })).toHaveCount(0);
});
