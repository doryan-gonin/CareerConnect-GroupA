import { expect, test } from "@playwright/test";
import { API, createJob, createResume, createUser, json, login } from "./helpers";

const dashboardRequests = /\/api\/(profiles\/me(?:\/resumes)?|applications\/me)(?:\?|$)/;
const jobRequests = /\/api\/(jobs(?:\/saved)?|applications\/me)(?:\?|$)/;

async function delayResponses(page, urls) {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  // Capture real API responses and hold only their delivery to the current page.
  const pending = new Set();
  const handler = async (route) => {
    const request = (async () => {
      const response = await route.fetch();
      await gate;
      // A route can unmount and abort a request before its held response is released.
      try {
        await route.fulfill({ response });
      } catch (error) {
        if (!String(error).includes("Route is already handled")) throw error;
      }
    })();
    pending.add(request);
    try {
      await request;
    } finally {
      pending.delete(request);
    }
  };
  await page.route(urls, handler);
  return {
    release,
    async close() {
      release();
      await page.unroute(urls, handler);
      await Promise.all(pending);
    },
  };
}

async function y(locator) {
  return locator.evaluate((element) => element.getBoundingClientRect().y + scrollY);
}

async function clearMotion(page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
}

for (const viewport of [
  { width: 320, height: 720 },
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
]) {
  test(`Dashboard loading reserves its application header at ${viewport.width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    await clearMotion(page);
    await login(page, await createUser(request));
    await page.getByRole("link", { name: "Analytics", exact: true }).click();
    const hold = await delayResponses(page, dashboardRequests);
    try {
      await page.getByRole("button", { name: "Back to dashboard", exact: true }).click();
      await expect(page.getByLabel("Loading profile")).toBeVisible();
      await expect(page.getByLabel("Loading resumes")).toBeVisible();
      const dashboard = page.getByRole("heading", { name: "Dashboard", exact: true });
      const profile = page.getByRole("heading", { name: "Profile Information" });
      const apps = page.getByRole("heading", { name: "My Applications", exact: true });
      const initial = await Promise.all([y(dashboard), y(profile), y(apps)]);
      hold.release();
      await expect(page.getByText("No applications submitted yet.")).toBeVisible();
      await expect(page.getByText("No resumes uploaded yet.")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Work Experience" })).toBeVisible();
      const loaded = await Promise.all([y(dashboard), y(profile), y(apps)]);
      expect(loaded.slice(0, 2)).toEqual(initial.slice(0, 2));
      expect(Math.abs(loaded[2] - initial[2])).toBeLessThanOrEqual(16);
    } finally {
      await hold.close();
    }
  });

  test(`Browse Jobs heading, filters and results chrome are fixed at ${viewport.width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    await clearMotion(page);
    const candidate = await createUser(request);
    const recruiter = await createUser(request, true);
    const job = await createJob(request, recruiter);
    const resume = await createResume(request, candidate);
    await json(
      await request.post(`${API}/jobs/${job.id}/apply`, {
        headers: candidate.headers,
        data: { resume_id: resume.id },
      }),
    );
    await login(page, candidate);
    const results = await delayResponses(page, /\/api\/jobs(?:\?|$)/);
    const badges = await delayResponses(page, /\/api\/jobs\/saved(?:\?|$)/);
    try {
      await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
      await expect(page.getByLabel("Loading jobs", { exact: true })).toBeVisible();
      const landmarks = [
        page.getByRole("heading", { name: "Browse jobs", exact: true }),
        page.getByRole("form", { name: "Search job postings" }),
        page.getByRole("heading", { name: "Job results" }),
      ];
      const initial = await Promise.all(landmarks.map(y));
      const response = page.waitForResponse((response) =>
        /\/api\/jobs(?:\?|$)/.test(response.url()),
      );
      results.release();
      await response;
      await expect(page.getByTestId("job-card")).toHaveCount(0);
      badges.release();
      const card = page.getByTestId("job-card").filter({ hasText: job.title });
      await expect(card.getByText("Applied", { exact: true })).toBeVisible();
      expect(await Promise.all(landmarks.map(y))).toEqual(initial);
      await expect(page.getByRole("status").filter({ hasText: /jobs? found/ })).toHaveCount(1);
    } finally {
      await Promise.all([results.close(), badges.close()]);
    }
  });
}

for (const target of ["dashboard", "jobs"]) {
  test(`history waits for ${target} scroll and yields when the user interacts`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 390, height: 720 });
    await clearMotion(page);
    const candidate = await createUser(request);
    const recruiter = await createUser(request, true);
    const resume = await createResume(request, candidate);
    const jobs = await Promise.all(Array.from({ length: 12 }, () => createJob(request, recruiter)));
    await Promise.all(
      jobs.map(async (job) => {
        await json(
          await request.post(`${API}/jobs/${job.id}/apply`, {
            headers: candidate.headers,
            data: { resume_id: resume.id },
          }),
        );
      }),
    );
    await login(page, candidate);
    if (target === "jobs")
      await page.getByRole("link", { name: "Browse Jobs", exact: true }).click();
    const loaded =
      target === "jobs"
        ? page.getByTestId("job-card").first()
        : page.getByText(jobs[0].title, { exact: true });
    await expect(loaded).toBeVisible();
    const savedTop = 1450;
    const expectTop = (value) => expect.poll(() => page.evaluate(() => scrollY)).toBe(value);
    await page.evaluate((value) => window.scrollTo(0, value), savedTop);
    await expectTop(savedTop);
    // The navbar is offscreen and Playwright's normal click would scroll it into view.
    await page
      .getByRole("link", { name: "Analytics", exact: true })
      .evaluate((link) => link.click());
    const analytics = page.getByRole("heading", { name: "Analytics", exact: true });
    await expect(analytics).toBeVisible();
    await expectTop(0);

    const endpoints = target === "jobs" ? jobRequests : dashboardRequests;
    for (const userTakesOver of [false, true]) {
      const hold = await delayResponses(page, endpoints);
      try {
        await page.goBack();
        await expect(page).toHaveURL(`/${target}`);
        await expect(
          page.getByLabel(target === "jobs" ? "Loading jobs" : "Loading profile", { exact: true }),
        ).toBeVisible();
        await expectTop(0);
        if (userTakesOver) {
          await page.mouse.wheel(0, 100);
          await expectTop(100);
        }
        hold.release();
        await expect(loaded).toBeVisible();
        await expectTop(userTakesOver ? 100 : savedTop);
        await hold.close();
        await page.goForward();
        await expect(analytics).toBeVisible();
        await expectTop(0);
      } finally {
        await hold.close();
      }
    }
  });
}
