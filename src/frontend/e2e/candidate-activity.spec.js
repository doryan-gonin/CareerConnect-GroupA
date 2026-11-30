import { expect, test } from "@playwright/test";
import {
  API,
  createApplication,
  createJob,
  createUser,
  json,
  login,
  selectNavMenuItem,
} from "./helpers";

// Analytics dates are interpreted as UTC by the API.
test.use({ timezoneId: "UTC" });

test("candidate can reopen a past interview and continue the conversation", async ({
  page,
  request,
}) => {
  const candidate = await createUser(request);
  const job = await createJob(request, await createUser(request, true));
  const application = await createApplication(request, candidate, job);
  const session = await json(
    await request.post(`${API}/interview/sessions`, {
      headers: candidate.headers,
      data: { application_id: application.id },
    }),
  );
  const firstAnswer = "I built a keyboard-friendly search interface.";
  await json(
    await request.post(`${API}/interview/sessions/${session.id}/messages`, {
      headers: candidate.headers,
      data: { content: firstAnswer },
    }),
  );

  await login(page, candidate);
  await selectNavMenuItem(page, "Interview Prep");
  await expect(page.getByRole("heading", { name: "Past sessions", exact: true })).toBeVisible();
  await page.getByRole("button", { name: new RegExp(job.title) }).click();
  await expect(page).toHaveURL(`/interview/${session.id}`);
  await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
  await expect(page.getByText(firstAnswer, { exact: true })).toBeVisible();
  await expect(page.getByText("STAR method", { exact: true })).toBeVisible();

  const nextAnswer = "I added a clear focus order and tested it with keyboard users.";
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(nextAnswer);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Quantify results", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(firstAnswer, { exact: true })).toBeVisible();
  await expect(page.getByText(nextAnswer, { exact: true })).toBeVisible();
  await expect(page.getByText("Quantify results", { exact: true })).toBeVisible();
});

test("candidate analytics reports recorded activity and supports independent date and grouping filters", async ({
  page,
  request,
}) => {
  const candidate = await createUser(request);
  const job = await createJob(request, await createUser(request, true));
  await createApplication(request, candidate, job);
  await login(page, candidate);

  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  await page.getByPlaceholder("Describe the job you want").fill(job.title);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const view = page.waitForResponse(
    (response) => new URL(response.url()).pathname === `/api/jobs/${job.id}/view` && response.ok(),
  );
  await page.getByRole("button", { name: new RegExp(job.title) }).click();
  await view;
  await page.getByRole("link", { name: "CareerConnect dashboard", exact: true }).click();
  await page.getByRole("button", { name: "View analytics", exact: true }).click();

  const chart = (unit, granularity) =>
    page.getByRole("img", {
      name: `Bar chart of ${unit} per ${granularity}. The peak is 1.`,
      exact: true,
    });
  await expect(chart("searches", "day")).toBeVisible();
  await expect(chart("applications", "day")).toBeVisible();
  await expect(chart("postings viewed", "day")).toBeVisible();
  await expect(page.getByText("$80,000", { exact: true })).toBeVisible();
  await expect(page.getByText("Based on the midpoint salary of 1 application.")).toBeVisible();
  await expect(page.getByText(job.category, { exact: true })).toBeVisible();
  await expect(page.getByText(job.location, { exact: true })).toBeVisible();

  const applicationsCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "Applications", exact: true }),
  });
  await applicationsCard.getByRole("combobox").click();
  await page.getByRole("option", { name: "By week", exact: true }).click();
  await expect(chart("applications", "week")).toBeVisible();

  await page.getByLabel("Applications start date", { exact: true }).fill("2000-01-01");
  await page.getByLabel("Applications end date", { exact: true }).fill("2000-01-02");
  await expect(page.getByText("No applications in this period.", { exact: true })).toBeVisible();
  await expect(chart("searches", "day")).toBeVisible();
});
