import { expect, test } from "@playwright/test";
import { API, createJob, createResume, createUser, json, login } from "./helpers";

const pdf = {
  name: "portfolio-resume.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF"),
};

function gate() {
  let release;
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

async function applicantAndJob(page, request) {
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter);
  await login(page, candidate);
  return { candidate, job, path: `/jobs/${job.id}/apply` };
}

for (const [width, height] of [
  [320, 800],
  [390, 844],
]) {
  test(`required resume has a direct upload path at ${width}px`, async ({
    browser,
    request,
    baseURL,
  }) => {
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
    });
    try {
      const { candidate, job, path } = await applicantAndJob(page, request);
      let uploads = 0;
      const uploading = gate();
      const resumeEndpoint = "**/api/profiles/me/resumes?make_default=false";
      await page.route(resumeEndpoint, async (route) => {
        uploads++;
        if (uploads === 1) {
          await route.fulfill({ status: 503, json: { detail: "Resume service unavailable." } });
        } else {
          await uploading.wait;
          await route.continue();
        }
      });
      await page.goto(path);
      const upload = page.getByRole("button", { name: "Upload Resume", exact: true });
      const submit = page.getByRole("button", { name: "Submit Application", exact: true });
      await expect(page.getByText("No resume on your profile")).toBeVisible();
      await expect(submit).toBeDisabled();
      await expect(upload).toHaveAccessibleDescription(/PDF only, up to 5 MB/);
      const chooserEvent = page.waitForEvent("filechooser");
      await upload.press("Enter");
      const chooser = await chooserEvent;
      await chooser.setFiles({
        name: "resume.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("not a PDF"),
      });
      await expect(upload).toHaveAccessibleDescription(/Choose a PDF file/);
      const file = page.locator('input[type="file"]');
      await file.setInputFiles({ ...pdf, buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
      await expect(upload).toHaveAccessibleDescription(/5 MB or smaller/);
      expect(uploads).toBe(0);
      await file.setInputFiles(pdf);
      await expect(upload).toHaveAccessibleDescription(
        /Resume not uploaded. Resume service unavailable/,
      );
      await expect(submit).toBeDisabled();
      await file.setInputFiles(pdf);
      try {
        await expect(page.getByRole("button", { name: "Uploading resume…" })).toBeDisabled();
        await expect(submit).toBeDisabled();
        await expect(
          page.getByRole("status").filter({ hasText: "Uploading resume…" }),
        ).toBeVisible();
      } finally {
        uploading.release();
      }
      const resume = page.getByRole("combobox", { name: "Resume (required)" });
      await expect(resume).toContainText(pdf.name);
      await expect(upload).toBeFocused();
      await expect(
        page.getByRole("status").filter({ hasText: "was uploaded and selected" }),
      ).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await submit.tap();
      await expect(page.getByRole("heading", { name: "Application Submitted" })).toBeFocused();
      const [application] = await request
        .get(`${API}/applications/me`, { headers: candidate.headers })
        .then(json);
      const [savedResume] = await request
        .get(`${API}/profiles/me/resumes`, { headers: candidate.headers })
        .then(json);
      expect(application).toMatchObject({ job_id: job.id, resume_id: savedResume.id });
      expect(savedResume.file_name).toBe(pdf.name);
      expect(uploads).toBe(2);
    } finally {
      await page.close();
    }
  });
}

test("validation identifies the actual input and keyboard retry preserves the application", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { candidate, job, path } = await applicantAndJob(page, request);
  const defaultResume = await createResume(request, candidate);
  const alternate = await json(
    await request.post(`${API}/profiles/me/resumes`, {
      headers: candidate.headers,
      multipart: { file: pdf },
    }),
  );
  await page.goto(path);
  const name = page.getByLabel("Full Name");
  await name.fill("Morgan Lee");
  const resume = page.getByRole("combobox", { name: "Resume (required)" });
  await expect(resume).toContainText(defaultResume.file_name);
  await resume.press("Enter");
  await page.getByRole("option", { name: pdf.name, exact: true }).click();
  await expect(resume).toContainText(pdf.name);
  await page.getByRole("button", { name: "Add language", exact: true }).click();
  await page.getByRole("button", { name: "Add link", exact: true }).click();
  const language = page.getByLabel("Language", { exact: true });
  const url = page.getByLabel("URL", { exact: true });
  const submit = page.getByRole("button", { name: "Submit Application", exact: true });
  const response = gate();
  let posts = 0;
  await page.route(`**/api/jobs/${job.id}/apply`, async (route) => {
    posts++;
    if (posts === 1) {
      await response.wait;
      await route.fulfill({
        status: 503,
        json: { detail: "The application service is temporarily unavailable." },
      });
    } else {
      await route.continue();
    }
  });
  await submit.press("Enter");
  await expect(url).toBeFocused();
  await expect(url).toHaveAttribute("aria-invalid", "true");
  await expect(url).toHaveAccessibleDescription("Enter a URL starting with https:// or http://.");
  await expect(language).toHaveAccessibleDescription("Language is required.");
  await url.fill("https://example.com/portfolio");
  await expect(url).not.toHaveAttribute("aria-invalid", "true");
  await submit.press("Enter");
  await expect(language).toBeFocused();
  expect(posts).toBe(0);
  await language.fill("Spanish");
  await submit.press("Enter");
  try {
    const pending = page.getByRole("button", { name: "Submitting application…" });
    await expect(pending).toBeDisabled();
    await expect(
      page.getByRole("status").filter({ hasText: "Sending your application. Please wait." }),
    ).toBeVisible();
    await expect(name).toBeDisabled();
    await expect(language).toBeDisabled();
    await expect(resume).toBeDisabled();
    await page.locator("form").evaluate((form) => form.requestSubmit());
    await page.keyboard.press("Enter");
    expect(posts).toBe(1);
  } finally {
    response.release();
  }
  const error = page.getByRole("alert").filter({ hasText: "Couldn’t Submit Your Application" });
  await expect(error).toBeFocused();
  await expect(error).toBeInViewport();
  await expect(error).toContainText("The application service is temporarily unavailable.");
  await expect(name).toHaveValue("Morgan Lee");
  await expect(language).toHaveValue("Spanish");
  await expect(url).toHaveValue("https://example.com/portfolio");
  await expect(resume).toContainText(pdf.name);
  await page.keyboard.press("Tab");
  await expect(submit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Application Submitted" })).toBeFocused();
  await expect(submit).toHaveCount(0);
  const applications = await request
    .get(`${API}/applications/me`, { headers: candidate.headers })
    .then(json);
  expect(applications).toHaveLength(1);
  expect(applications[0]).toMatchObject({
    job_id: job.id,
    resume_id: alternate.id,
    languages: [{ language: "Spanish", fluency_level: "Fluent" }],
    links: [{ link_type: "github", url: "https://example.com/portfolio" }],
  });
  expect(posts).toBe(2);
  await page.getByRole("link", { name: "My Applications" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText(job.title, { exact: true })).toBeVisible();
  await page.goto(path);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Already Applied" })).toBeVisible();
  await expect(submit).toHaveCount(0);
  await page.getByRole("button", { name: "Back to Posting" }).click();
  await expect(page.getByRole("button", { name: "Already applied" })).toBeDisabled();
});

test("a failed resume lookup offers retry without treating a saved resume as missing", async ({
  page,
  request,
}) => {
  const { candidate, path } = await applicantAndJob(page, request);
  const resume = await createResume(request, candidate);
  let failLookup = true;
  await page.route("**/api/profiles/me/resumes", async (route) => {
    if (failLookup) {
      await route.fulfill({ status: 503, json: { detail: "Resume service unavailable." } });
    } else {
      await route.continue();
    }
  });
  await page.goto(path);
  const submit = page.getByRole("button", { name: "Submit Application", exact: true });
  await expect(
    page.getByRole("alert").filter({ hasText: "Couldn’t load your resumes." }),
  ).toBeVisible();
  await expect(page.getByText("No resume on your profile")).toHaveCount(0);
  await expect(submit).toBeDisabled();
  failLookup = false;
  await page.getByRole("button", { name: "Retry Loading Resumes" }).press("Enter");
  const savedResume = page.getByRole("combobox", { name: "Resume (required)" });
  await expect(savedResume).toContainText(resume.file_name);
  await expect(savedResume).toBeFocused();
  await expect(submit).toBeEnabled();
});
