import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const jobs = { applied: "[DEMO] Frontend Developer", saved: "[DEMO] Backend Developer" };

async function login(page, role) {
  const password = process.env[`E2E_LIVE_${role.toUpperCase()}_PASSWORD`];
  if (!password) throw new Error("Launch through e2e-live/run.mjs with the private credentials.");
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(`cc-demo-beta-${role}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Log out", exact: true })).toBeVisible();
}

test("public beta routes start on HTTPS and protect the dashboard", async ({ page, request }) => {
  const health = await request.get("/healthz");
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toEqual({ status: "ok" });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Log in", exact: true })).toBeVisible();
});

test("seeded candidate can browse jobs, saved jobs, applications, profile, and resume", async ({
  page,
}) => {
  await login(page, "candidate");
  await expect(page.getByText("French", { exact: true })).toBeVisible();
  await expect(page.getByText("demo-resume.pdf", { exact: true })).toBeVisible();
  await expect(page.getByText(jobs.applied, { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Saved Jobs", exact: true }).click();
  await expect(page.getByTestId("saved-job-item").filter({ hasText: jobs.saved })).toBeVisible();
  await expect(
    page.getByTestId("saved-job-item").filter({ hasText: "[DEMO] QA Engineer" }),
  ).toContainText("Closed");
  await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
  const job = page.getByTestId("job-card").filter({ hasText: jobs.applied });
  await expect(job).toBeVisible();
  await page.getByRole("button", { name: /AI suggested/ }).click();
  await expect(job.getByText("✨ AI suggested", { exact: true })).toBeVisible({ timeout: 30_000 });
});

test("seeded candidate can see notifications, analytics, and resume an interview", async ({
  page,
}) => {
  await login(page, "candidate");
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.getByText("Demo interview invitation", { exact: true })).toBeVisible();
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
  await expect(page.getByText("Where you apply most", { exact: true })).toBeVisible();
  await page.goto("/interview");
  await page.getByRole("button", { name: /Frontend Developer/ }).click();
  await expect(page.getByText("Demo prompt: tell me about a project you tested.")).toBeVisible();
});

test("seeded recruiter can review the applicant and download their synthetic PDF", async ({
  page,
}) => {
  await login(page, "recruiter");
  await expect(
    page.getByRole("heading", { name: "Recruiter Dashboard", exact: true }),
  ).toBeVisible();
  const job = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: jobs.applied, exact: true }),
  });
  await job.getByRole("button", { name: "View Applicants", exact: true }).click();
  await expect(page.getByText("Demo Candidate", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Application Status", { exact: true })).toHaveValue("Interview");
  await page.getByRole("button", { name: "View Resume", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /Resume/ });
  await expect(dialog.getByText("demo-resume.pdf", { exact: true })).toBeVisible();
  // Headless Chromium can emit a separate download for the iframe preview.
  const [download] = await Promise.all([
    page.waitForEvent("download", {
      predicate: (file) => file.suggestedFilename() === "demo-resume.pdf",
    }),
    dialog.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  expect(await download.failure()).toBeNull();
  expect(await readFile(await download.path(), "utf8")).toContain("Synthetic resume - React");
});
