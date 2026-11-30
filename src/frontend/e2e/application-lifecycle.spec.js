import { expect, test } from "@playwright/test";
import { createApplication, createJob, createUser, login, selectNavMenuItem } from "./helpers";

const notificationBell = (page) =>
  page.getByRole("button", { name: /^Notifications(?: \(\d+ unread\))?$/ });

test("recruiter status changes are visible to the candidate and trigger an interview invitation", async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter);
  await createApplication(request, candidate, job);

  await login(page, candidate);
  const candidateApplication = page
    .getByRole("tabpanel", { name: "My Applications", exact: true })
    .getByRole("listitem")
    .filter({ hasText: job.title });
  await expect(candidateApplication.getByText("Applied", { exact: true })).toBeVisible();

  const recruiterContext = await browser.newContext({ baseURL });
  try {
    const recruiterPage = await recruiterContext.newPage();
    await login(recruiterPage, recruiter);
    const posting = recruiterPage.getByRole("article").filter({
      has: recruiterPage.getByRole("heading", { name: job.title, exact: true }),
    });
    await posting.getByRole("button", { name: "View Applicants", exact: true }).click();
    const recruiterStatus = posting.getByLabel("Application Status", { exact: true });
    await expect(recruiterStatus).toHaveValue("Applied");

    for (const status of ["Under Review", "Interview", "Offered"]) {
      await recruiterStatus.selectOption(status);
      await expect(posting.getByRole("status")).toContainText(`Status: ${status}`);
      await page.reload();
      await expect(candidateApplication.getByText(status, { exact: true })).toBeVisible();

      if (status === "Interview") {
        await notificationBell(page).click();
        await page.getByRole("button", { name: `Interview Invitation: ${job.title}` }).click();
        await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
        await expect(page.getByText("Interview", { exact: true })).toBeVisible();
        await page.getByRole("link", { name: "CareerConnect dashboard", exact: true }).click();
      }
    }
  } finally {
    await recruiterContext.close();
  }
});

test("saving a job with an upcoming deadline creates one reminder that opens the posting", async ({
  page,
  request,
}) => {
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  // Seed a job due tomorrow so this journey can focus on the applicant.
  const job = await createJob(request, recruiter, {
    deadline: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });

  await login(page, candidate);
  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  await page.getByPlaceholder("Describe the job you want").fill(job.title);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const card = page.getByTestId("job-card").filter({ hasText: job.title });
  await card.getByRole("button", { name: "Save job", exact: true }).click();
  // The bookmark label updates optimistically; it is enabled again after persistence.
  await expect(card.getByRole("button", { name: "Remove saved job", exact: true })).toBeEnabled();

  await selectNavMenuItem(page, "Saved Jobs");
  const saved = page.getByTestId("saved-job-item").filter({ hasText: job.title });
  await expect(saved.locator("time")).toHaveAttribute(
    "datetime",
    new Date(job.deadline).toISOString(),
  );
  await expect(saved.getByText("Closing soon", { exact: true })).toBeVisible();

  const reminderTitle = `Upcoming deadline: ${job.title}`;
  const reminder = page.getByRole("button", { name: reminderTitle });
  await notificationBell(page).click();
  await expect(reminder).toContainText(`The application deadline for ${job.title}`);

  await page.reload();
  await notificationBell(page).click();
  await expect(reminder).toHaveCount(1);
  await reminder.click();
  await expect(page).toHaveURL(`/jobs/${job.id}`);
  await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
});
