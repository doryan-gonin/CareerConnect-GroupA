import { expect, test } from "@playwright/test";
import {
  API,
  createJob,
  createResume,
  createUser,
  json,
  login,
  notifications,
  selectNavMenuItem,
} from "./helpers";

const bio = "I hire for accessible public-interest software.";
const company = "Northwind Studio";

test("a recruiter edits shared details and a candidate views them from posting and status", async ({
  page,
  request,
}) => {
  const recruiter = await createUser(request, true);
  const candidate = await createUser(request);
  const job = await createJob(request, recruiter, { company_name: company });
  const resume = await createResume(request, candidate);
  const application = await json(
    await request.post(`${API}/jobs/${job.id}/apply`, {
      headers: candidate.headers,
      data: { resume_id: resume.id },
    }),
  );

  await login(page, recruiter);
  await page.getByRole("button", { name: "My Profile" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("First Name").fill("Mira");
  await page.getByLabel("Last Name").fill("Example");
  await page.getByLabel("Company", { exact: true }).fill(company);
  await page.getByLabel("Job Title", { exact: true }).fill("Hiring Lead");
  await page.getByLabel("Location", { exact: true }).fill("Montréal");
  await page.getByLabel("Bio", { exact: true }).fill(bio);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile updated successfully.")).toBeVisible();
  await page.getByRole("button", { name: "Create Job" }).click();
  await expect(page.getByLabel("Company Name", { exact: true })).toHaveValue(company);
  await json(
    await request.patch(`${API}/applications/${application.id}/status`, {
      headers: recruiter.headers,
      data: { status: "Interview" },
    }),
  );
  const received = await notifications(request, candidate);
  expect(received.notifications[0].message).toContain("Updated by Mira Example.");
  expect(received.notifications[0].message).not.toContain(recruiter.email);

  await selectNavMenuItem(page, "Log out");
  await login(page, candidate);
  const attribution = page.getByRole("button", { name: "Updated by Mira Example" });
  await attribution.click();
  const dialog = page.getByRole("dialog", { name: "Recruiter Profile" });
  await expect(dialog.getByText(bio)).toBeVisible();
  await expect(dialog.getByText(recruiter.email)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(attribution).toBeFocused();

  await page.goto(`/jobs/${job.id}`);
  await page.getByRole("button", { name: "View Recruiter Profile" }).click();
  await expect(dialog.getByRole("heading", { name: "Mira Example" })).toBeVisible();
  await expect(dialog.getByText(`Hiring Lead · ${company}`)).toBeVisible();
  await expect(dialog.getByText("Montréal")).toBeVisible();
});

test("the owned applicant dialog shows edited submission snapshots under the new posting order", async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  const recruiter = await createUser(request, true);
  const candidate = await createUser(request);
  const job = await createJob(request, recruiter, { title: "Accessible Design Engineer" });
  const newerJob = await createJob(request, recruiter, { title: "Frontend Lead" });
  const secondCandidate = await createUser(request);
  const secondResume = await createResume(request, secondCandidate);
  const secondApplication = await json(
    await request.post(`${API}/jobs/${job.id}/apply`, {
      headers: secondCandidate.headers,
      data: {
        resume_id: secondResume.id,
        languages: [{ language: "German", fluency_level: "Fluent" }],
      },
    }),
  );
  await json(
    await request.patch(`${API}/applications/${secondApplication.id}/status`, {
      headers: recruiter.headers,
      data: { status: "Interview" },
    }),
  );
  await createResume(request, candidate);
  for (const [section, data] of Object.entries({
    links: { link_type: "github", url: "https://example.com/original" },
    languages: { language: "French", fluency_level: "Fluent" },
    education: { institution: "Northwind College", degree: "BSc" },
    experience: { company_name: "Northwind Lab", job_title: "Engineer" },
  })) {
    await json(
      await request.post(`${API}/profiles/me/${section}`, { headers: candidate.headers, data }),
    );
  }
  await login(page, candidate);
  await page.goto(`/jobs/${job.id}/apply`);
  await page.getByLabel("URL", { exact: true }).fill("https://example.com/submitted");
  await page.getByLabel("Language", { exact: true }).fill("Spanish");
  await page.getByLabel("Institution", { exact: true }).fill("Montreal Design School");
  await page.getByLabel("Job title", { exact: true }).fill("Accessibility Engineer");
  await page.getByRole("button", { name: "Submit Application", exact: true }).click();
  await expect(page.getByText("Your application was submitted successfully!")).toBeVisible();
  const profile = await json(
    await request.get(`${API}/profiles/me`, { headers: candidate.headers }),
  );
  expect(profile.links[0].url).toBe("https://example.com/original");
  expect(profile.languages[0].language).toBe("French");
  expect(profile.education[0].institution).toBe("Northwind College");
  expect(profile.experience[0].job_title).toBe("Engineer");

  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const recruiterPage = await context.newPage();
    await login(recruiterPage, recruiter);
    const postings = recruiterPage.getByRole("article");
    const headings = postings.getByRole("heading", { level: 3 });
    await expect(headings).toHaveText([job.title, newerJob.title]);
    const sort = recruiterPage.getByRole("combobox", { name: "Sort postings" });
    await sort.selectOption("posted_at");
    await expect(headings).toHaveText([newerJob.title, job.title]);
    await sort.selectOption("recent_application");
    const ownedPosting = postings.filter({ hasText: job.title });
    await expect(ownedPosting.getByText("2 applications", { exact: false })).toBeVisible();
    await ownedPosting.getByRole("button", { name: "View Applicants", exact: true }).click();
    await expect(ownedPosting.getByText("Showing 2 of 2")).toBeVisible();
    const rows = ownedPosting.getByRole("combobox", { name: "Application Status", exact: true });
    await expect(rows.nth(0)).toHaveValue("Applied");
    const applicantSort = ownedPosting.getByLabel("Sort applicants");
    await applicantSort.selectOption("oldest");
    await expect(rows.nth(0)).toHaveValue("Interview");
    await applicantSort.selectOption("pipeline");
    await expect(rows.nth(0)).toHaveValue("Applied");
    await applicantSort.selectOption("reverse-pipeline");
    await expect(rows.nth(0)).toHaveValue("Interview");
    await ownedPosting.getByRole("button", { name: "Applied", exact: true }).click();
    await expect(ownedPosting.getByText("Showing 1 of 2")).toBeVisible();
    const language = ownedPosting.getByLabel("Filter by language");
    await language.fill("German");
    await expect(ownedPosting.getByText("No applicants match these filters.")).toBeVisible();
    await language.fill("sPaNiSh");
    await expect(ownedPosting.getByText("Showing 1 of 2")).toBeVisible();
    const details = ownedPosting.getByRole("button", { name: "View Details", exact: true });
    await details.click();
    const dialog = recruiterPage.getByRole("dialog");
    await expect(dialog.getByRole("link", { name: "https://example.com/submitted" })).toBeVisible();
    await expect(dialog.getByText("Spanish · Fluent")).toBeVisible();
    await expect(dialog.getByText("Montreal Design School")).toBeVisible();
    await expect(dialog.getByText("Accessibility Engineer")).toBeVisible();
    await recruiterPage.keyboard.press("Escape");
    await expect(details).toBeFocused();
    await expect(
      ownedPosting.getByRole("button", { name: "View Resume", exact: true }),
    ).toBeVisible();
    await recruiterPage.getByRole("button", { name: /^Notifications/ }).click();
    await recruiterPage
      .getByRole("button", { name: `New Application: ${job.title}` })
      .last()
      .click();
    await expect(ownedPosting.getByText("Showing 2 of 2")).toBeVisible();
  } finally {
    await context.close();
  }
});
