import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { API, createJob, createUser, json, login, saveJobViaApi } from "./helpers";

const hour = 60 * 60 * 1000;
const deadlineField = "Application deadline (optional)";
const browserFits = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// Asia/Kathmandu is UTC+05:45 all year. Prove the UTC value isn't merely a
// duplicate of the recruiter input or rounded to a whole-hour offset.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test.describe(`${viewport.width}px recruiter viewport`, () => {
    test.use({ viewport, timezoneId: "Asia/Kathmandu" });

    test("recruiter enters, edits and clears an optional local deadline", async ({
      page,
      request,
    }) => {
      const recruiter = await createUser(request, true);
      const title = `Deadline posting ${randomUUID()}`;
      const initial = new Date(Date.now() + 25 * hour);
      initial.setUTCSeconds(0, 0);
      const edited = new Date(initial.getTime() + 12 * hour);
      const toKathmandu = (date) =>
        new Date(date.getTime() + 5.75 * hour).toISOString().slice(0, 16);

      await login(page, recruiter);
      await page.getByRole("button", { name: "+ Create Job", exact: true }).click();
      const form = page.getByRole("heading", { name: "Create Job Posting" }).locator("..");
      await form.getByLabel("Job Title", { exact: true }).fill(title);
      await form.getByLabel("Company Name", { exact: true }).fill("CareerConnect Labs");
      await form.locator("#create-job-location").fill("Montreal, QC");
      await form.getByPlaceholder(/Describe the responsibilities/).fill("Build accessible tools.");
      const input = form.getByLabel(deadlineField, { exact: true });
      await expect(input).toHaveAccessibleDescription(/local time zone/);
      await expect.poll(() => browserFits(page)).toBe(true);
      await input.fill("2000-01-01T12:00");
      await form.getByRole("button", { name: "Publish Job" }).click();
      await expect(form.getByRole("alert")).toHaveText(
        "Application deadline must be in the future.",
      );
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await input.fill(toKathmandu(initial));
      await form.getByRole("button", { name: "Publish Job" }).click();

      const card = page
        .getByRole("article")
        .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      const time = card.locator("time");
      await expect(time).toHaveAttribute("datetime", initial.toISOString());
      await expect(card.getByText("Closing soon", { exact: true })).toBeVisible();
      await card.getByRole("button", { name: "Edit Job" }).press("Enter");
      const edit = card.getByLabel(deadlineField, { exact: true });
      await expect(edit).toHaveValue(toKathmandu(initial));
      await expect.poll(() => browserFits(page)).toBe(true);
      await edit.fill(toKathmandu(edited));
      await card.getByRole("button", { name: "Save Changes" }).click();
      await expect(time).toHaveAttribute("datetime", edited.toISOString());
      await page.reload();
      await expect(time).toHaveAttribute("datetime", edited.toISOString());

      await card.getByRole("button", { name: "Edit Job" }).click();
      await card.getByRole("button", { name: "Clear deadline" }).press("Enter");
      await expect(edit).toBeFocused();
      await expect(edit).toHaveValue("");
      await card.getByRole("button", { name: "Save Changes" }).click();
      await expect(time).toHaveCount(0);
      const jobs = await json(
        await request.get(`${API}/jobs/mine`, { headers: recruiter.headers }),
      );
      expect(jobs.find((job) => job.title === title)?.deadline).toBeNull();
    });
  });
}

test.describe("390px candidate viewport", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("candidate sorts by deadline and sees the date in the card, preview and posting", async ({
    page,
    request,
  }) => {
    const candidate = await createUser(request);
    const recruiter = await createUser(request, true);
    const prefix = `Deadline ${randomUUID()}`;
    const now = Date.now();
    const earlyDeadline = new Date(now + 26 * hour).toISOString();
    const early = await createJob(request, recruiter, {
      title: `${prefix} Early`,
      deadline: earlyDeadline,
    });
    const later = await createJob(request, recruiter, {
      title: `${prefix} Later`,
      deadline: new Date(now + 80 * hour).toISOString(),
    });
    const undated = await createJob(request, recruiter, { title: `${prefix} Undated` });

    await login(page, candidate);
    await page.goto("/jobs");
    await page.getByRole("searchbox", { name: "Keyword" }).fill(prefix);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const cards = page.getByTestId("job-card");
    await expect(cards.getByRole("heading")).toHaveText([undated.title, later.title, early.title]);
    await page.getByRole("combobox", { name: "Sort by" }).press("Enter");
    await page.getByRole("option", { name: "Soonest deadline" }).click();
    await expect(cards.getByRole("heading")).toHaveText([early.title, later.title, undated.title]);
    await expect(cards.nth(0).locator("time")).toHaveAttribute("datetime", earlyDeadline);
    await expect(cards.nth(0).getByText("Closing soon", { exact: true })).toBeVisible();
    await expect(cards.nth(1).getByText("Closing soon", { exact: true })).toHaveCount(0);
    await expect(cards.nth(2).locator("time")).toHaveCount(0);
    await cards.nth(0).getByRole("button", { name: early.title }).click();
    const preview = page.getByRole("region", { name: early.title, exact: true });
    await expect(preview.locator("time")).toHaveAttribute("datetime", earlyDeadline);
    await expect.poll(() => browserFits(page)).toBe(true);
    await preview.getByRole("link", { name: "Expand" }).click();
    await expect(page).toHaveURL(`/jobs/${early.id}`);
    await expect(page.locator("main time")).toHaveAttribute("datetime", earlyDeadline);
  });
});

test("passing a deadline closes the posting but leaves the saved item visible", async ({
  page,
  request,
}) => {
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter, {
    deadline: new Date(Date.now() + 8_000).toISOString(),
  });
  await saveJobViaApi(request, candidate, job.id);
  await login(page, candidate);
  await page.goto("/saved");
  const saved = page.getByTestId("saved-job-item").filter({ hasText: job.title });
  await expect(saved.locator("time")).toBeVisible();
  await expect
    .poll(async () => (await request.get(`${API}/jobs/${job.id}`)).status(), { timeout: 12_000 })
    .toBe(404);
  // The public 404 alone doesn't prove archiving; the recruiter API returns
  // the stored is_active flag, which must be changed by the background sweep.
  await expect
    .poll(async () => {
      const jobs = await json(
        await request.get(`${API}/jobs/mine`, { headers: recruiter.headers }),
      );
      return jobs.find((posting) => posting.id === job.id)?.is_active;
    })
    .toBe(false);
  await page.reload();
  await expect(saved.getByText("Closed", { exact: true })).toBeVisible();
  await expect(saved.getByRole("button", { name: "View posting" })).toHaveCount(0);
  await page.goto(`/jobs/${job.id}`);
  await expect(page.getByText(/posting may have expired/)).toBeVisible();
});
