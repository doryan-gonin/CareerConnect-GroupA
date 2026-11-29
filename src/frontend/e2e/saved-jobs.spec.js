import { expect, test as base } from "@playwright/test";
import { closeJob, createJob, createUser, getSavedJobIds, login, saveJobViaApi } from "./helpers";

const test = base.extend({
  recruiter: async ({ request }, withRecruiter) => {
    await withRecruiter(await createUser(request, true));
  },
  applicant: async ({ request }, withApplicant) => {
    await withApplicant(await createUser(request));
  },
  job: async ({ request, recruiter }, withJob) => {
    await withJob(await createJob(request, recruiter));
  },
});

const save = "Save job";
const remove = "Remove saved job";
const empty = "You have no saved jobs yet.";

async function searchJobByTitle(page, title) {
  await page.getByPlaceholder("Describe the job you want").fill(title);
  const searched = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/jobs" && url.searchParams.get("keyword") === title;
  });
  await page.getByRole("button", { name: "Search", exact: true }).click();
  expect((await searched).ok()).toBeTruthy();
  const card = page.getByTestId("job-card").filter({ hasText: title });
  await expect(card).toBeVisible();
  return card;
}

async function browseJob(page, job) {
  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  return searchJobByTitle(page, job.title);
}

async function openSavedJobsTab(page) {
  await page.goto("/dashboard");
  await page.getByRole("tab", { name: "Saved Jobs", exact: true }).click();
  return page.getByRole("tabpanel", { name: "Saved Jobs", exact: true });
}

function savedItem(panel, job) {
  return panel.getByTestId("saved-job-item").filter({ hasText: job.title });
}

test.describe("Saved jobs", () => {
  test("applicant can bookmark a job from the job card and see it in Saved Jobs", async ({
    page,
    request,
    applicant,
    job,
  }) => {
    await login(page, applicant);
    const card = await browseJob(page, job);
    const bookmark = card.getByRole("button", { name: save, exact: true });
    await expect(bookmark).toHaveAttribute("aria-pressed", "false");
    await bookmark.click();
    await expect(card.getByRole("button", { name: remove, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect.poll(() => getSavedJobIds(request, applicant)).toEqual([job.id]);

    const panel = await openSavedJobsTab(page);
    await expect(savedItem(panel, job)).toContainText(job.company_name);
  });

  test("bookmark state persists after reloading the job browsing page", async ({
    page,
    applicant,
    job,
  }) => {
    await login(page, applicant);
    const card = await browseJob(page, job);
    await card.getByRole("button", { name: save, exact: true }).click();
    await expect(card.getByRole("button", { name: remove, exact: true })).toBeVisible();

    await page.reload();
    const reloadedCard = await searchJobByTitle(page, job.title);
    await expect(reloadedCard.getByRole("button", { name: remove, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("applicant can unsave a job from the job browsing page", async ({
    page,
    request,
    applicant,
    job,
  }) => {
    await saveJobViaApi(request, applicant, job.id);
    await login(page, applicant);
    const card = await browseJob(page, job);
    await card.getByRole("button", { name: remove, exact: true }).click();
    await expect(card.getByRole("button", { name: save, exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect.poll(() => getSavedJobIds(request, applicant)).toEqual([]);

    const panel = await openSavedJobsTab(page);
    await expect(panel.getByText(empty, { exact: true })).toBeVisible();
  });

  test("applicant can unsave a job from the Saved Jobs tab", async ({
    page,
    request,
    applicant,
    job,
  }) => {
    await saveJobViaApi(request, applicant, job.id);
    await login(page, applicant);
    const panel = await openSavedJobsTab(page);
    const item = savedItem(panel, job);
    await item.getByRole("button", { name: remove, exact: true }).click();
    await expect(panel.getByText(empty, { exact: true })).toBeVisible();
    await expect(item).toHaveCount(0);
    await expect.poll(() => getSavedJobIds(request, applicant)).toEqual([]);

    const card = await browseJob(page, job);
    await expect(card.getByRole("button", { name: save, exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("bookmark in the job preview panel stays in sync with the job card", async ({
    page,
    applicant,
    job,
  }) => {
    await login(page, applicant);
    const card = await browseJob(page, job);
    await card.getByRole("button", { name: job.title, exact: true }).click();
    const preview = page.getByRole("region", { name: job.title, exact: true });
    await expect(preview.getByRole("link", { name: "Expand", exact: true })).toBeVisible();

    await preview.getByRole("button", { name: save, exact: true }).click();
    await expect(preview.getByRole("button", { name: remove, exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: remove, exact: true })).toBeVisible();
  });

  test("applicant can open the posting for a saved job", async ({
    page,
    request,
    applicant,
    job,
  }) => {
    await saveJobViaApi(request, applicant, job.id);
    await login(page, applicant);
    const panel = await openSavedJobsTab(page);
    await savedItem(panel, job).getByRole("button", { name: "View posting", exact: true }).click();

    await expect(page).toHaveURL(new RegExp(`/jobs/${job.id}$`));
    await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
  });

  test("a job closed after saving stays in the list with a Closed badge", async ({
    page,
    request,
    recruiter,
    applicant,
    job,
  }) => {
    await saveJobViaApi(request, applicant, job.id);
    await closeJob(request, recruiter, job.id);
    await login(page, applicant);

    const panel = await openSavedJobsTab(page);
    const item = savedItem(panel, job);
    await expect(item.getByText("Closed", { exact: true })).toBeVisible();
    await expect(item.getByRole("button", { name: "View posting", exact: true })).toHaveCount(0);
  });

  test("saved jobs are private to each applicant", async ({ page, request, applicant, job }) => {
    const otherApplicant = await createUser(request);
    await saveJobViaApi(request, otherApplicant, job.id);
    await login(page, applicant);

    const panel = await openSavedJobsTab(page);
    await expect(panel.getByText(empty, { exact: true })).toBeVisible();
    await expect(panel.getByTestId("saved-job-item")).toHaveCount(0);
  });

  test("recruiters do not see bookmark buttons", async ({ page, recruiter, job }) => {
    await login(page, recruiter);
    const card = await browseJob(page, job);
    await card.getByRole("button", { name: job.title, exact: true }).click();
    const preview = page.getByRole("region", { name: job.title, exact: true });
    await expect(preview.getByRole("link", { name: "Expand", exact: true })).toBeVisible();
    await expect(page.getByTestId("bookmark-button")).toHaveCount(0);
  });
});
