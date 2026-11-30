import { expect, test } from "@playwright/test";
import { API, createJob, createResume, createUser, json, login, openNavMenu } from "./helpers";

test("candidate searches, opens posting, submits resume and sees duplicate protection", async ({
  page,
  request,
}) => {
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter);
  await createResume(request, candidate);
  await login(page, candidate);
  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  await page.getByPlaceholder("Describe the job you want").fill(job.title);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(job.title) }).click();
  await page.getByRole("link", { name: "Expand", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: job.title, exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Apply Now/i }).click();
  await expect(
    page.getByRole("heading", { name: "Submit Your Application", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Submit Application", exact: true }).click();
  await expect(page.getByText("Your application was submitted successfully!")).toBeVisible();
  const applications = await json(
    await request.get(`${API}/applications/me`, { headers: candidate.headers }),
  );
  expect(applications).toHaveLength(1);
  expect(applications[0].job_id).toBe(job.id);
  await page.getByRole("button", { name: /Back to Posting/ }).click();
  await expect(page.getByRole("button", { name: /Already Applied/i })).toBeDisabled();
  await page.getByRole("link", { name: "CareerConnect dashboard", exact: true }).click();
  await expect(page.getByText(job.title, { exact: true })).toBeVisible();
});

test("posting and application navigation fits a phone without clipping actions", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const job = await createJob(request, await createUser(request, true));
  await login(page, await createUser(request));

  for (const [path, heading] of [
    [`/jobs/${job.id}`, job.title],
    [`/jobs/${job.id}/apply`, "Submit Your Application"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: "Browse Jobs" })).toBeInViewport();
    await expect(header.getByRole("link", { name: "CareerConnect dashboard" })).toBeInViewport();
    await expect(header.getByRole("button", { name: "Menu", exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const menu = await openNavMenu(page);
    await expect(menu.getByRole("menuitem", { name: "Log out", exact: true })).toBeInViewport();
    await page.keyboard.press("Escape");
  }
});

test("search gives meaningful empty results and reset restores jobs", async ({ page, request }) => {
  await createJob(request, await createUser(request, true));
  await login(page, await createUser(request));
  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  await page.getByPlaceholder("Describe the job you want").fill("no-such-job-xyz-123");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("No jobs found matching your search.")).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByPlaceholder("Describe the job you want")).toHaveValue("");
  await expect(page.getByText(/Showing 1/)).toBeVisible();
});

test("narrow job search labels inputs and returns focus after opening a preview", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter, {
    title: `Accessibility Engineer ${"LongWord".repeat(12)}`,
    company_name: "Synthetic Design Studio",
  });
  await login(page, await createUser(request));
  await page.goto("/jobs");
  const keyword = page.getByRole("searchbox", { name: "Keyword" });
  await keyword.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(keyword).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Location", exact: true })).toBeVisible();
  await keyword.fill(job.title);
  await keyword.press("Enter");
  const card = page.getByTestId("job-card").filter({ hasText: job.title });
  const result = card.getByRole("button", { name: job.title, exact: true });
  await expect(card.getByRole("button", { name: "Save job", exact: true })).toBeVisible();
  await expect(result.getByRole("button")).toHaveCount(0);
  await result.press("Enter");
  await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeFocused();
  await expect(result).toBeHidden();
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
  expect(await overflow()).toBe(false);
  const back = page.getByRole("button", { name: "Back to results" });
  await back.press("Enter");
  await expect(result).toBeFocused();
  await expect(keyword).toHaveValue(job.title);
  expect(await overflow()).toBe(false);
});

test("keyboard retry reissues the failed search and keeps focus on results", async ({
  page,
  request,
}) => {
  const job = await createJob(request, await createUser(request, true));
  await login(page, await createUser(request));
  await page.goto("/jobs");
  await expect(page.getByRole("button", { name: job.title, exact: true })).toBeVisible();
  const matchesSearch = (url) =>
    url.pathname === "/api/jobs" && url.searchParams.get("keyword") === job.title;
  await page.route(
    matchesSearch,
    (route) => route.fulfill({ status: 503, json: { detail: "Search temporarily unavailable." } }),
    { times: 1 },
  );
  const keyword = page.getByRole("searchbox", { name: "Keyword" });
  await keyword.fill(job.title);
  const [failed] = await Promise.all([
    page.waitForResponse((response) => matchesSearch(new URL(response.url()))),
    keyword.press("Enter"),
  ]);
  expect(failed.status()).toBe(503);
  const error = page.getByRole("alert").filter({ hasText: "Couldn’t load job postings" });
  await expect(error).toBeVisible();
  await expect(page.getByText("No jobs found matching your search.")).toHaveCount(0);
  const { promise: pending, resolve: release } = Promise.withResolvers();
  await page.route(matchesSearch, async (route) => {
    await pending;
    await route.continue();
  });
  try {
    const [retryRequest] = await Promise.all([
      page.waitForRequest((request) => request.url() === failed.url()),
      error.getByRole("button", { name: "Try again" }).press("Enter"),
    ]);
    const heading = page.getByRole("heading", { name: "Job results" });
    await expect(page.getByRole("status")).toHaveText("Updating jobs…");
    await expect(heading).toBeFocused();
    const response = retryRequest.response();
    release();
    expect((await response)?.ok()).toBe(true);
    await expect(keyword).toHaveValue(job.title);
    const result = page.getByRole("button", { name: job.title, exact: true });
    await expect(result).toBeVisible();
    await expect(error).toHaveCount(0);
    await expect(heading).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(result).toBeFocused();
  } finally {
    release();
  }
});

test("mobile keyboard cannot open an old posting while a replacement search is pending", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const recruiter = await createUser(request, true);
  const replacement = await createJob(request, recruiter);
  const old = await createJob(request, recruiter);
  await login(page, await createUser(request));
  await page.goto("/jobs");
  const oldResult = page.getByRole("button", { name: old.title, exact: true });
  await expect(oldResult).toBeVisible();
  const searchUrl = (url) =>
    url.pathname === "/api/jobs" && url.searchParams.get("keyword") === replacement.title;
  const { promise: pending, resolve: release } = Promise.withResolvers();
  await page.route(searchUrl, async (route) => {
    await pending;
    await route.continue();
  });
  try {
    const keyword = page.getByRole("searchbox", { name: "Keyword" });
    await keyword.fill(replacement.title);
    await keyword.press("Enter");
    await expect(page.getByRole("status")).toHaveText("Updating jobs…");
    const reset = page.getByRole("button", { name: "Reset", exact: true });
    await reset.focus();
    await page.keyboard.press("Tab");
    if (await oldResult.count()) await page.keyboard.press("Enter");
    const stalePreview = await page.getByRole("region", { name: old.title }).isVisible();
    if (!stalePreview) await reset.focus();
    release();
    const nextResult = page.getByRole("button", { name: replacement.title, exact: true });
    await expect(nextResult).toBeVisible();
    await expect(oldResult).toHaveCount(0);
    expect(stalePreview).toBe(false);
    await expect(reset).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(nextResult).toBeFocused();
  } finally {
    release();
  }
});
