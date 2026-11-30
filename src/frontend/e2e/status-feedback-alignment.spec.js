import { expect, test } from "@playwright/test";
import { createApplication, createJob, createUser, login } from "./helpers";

const shortError = "Could not update status.";
const longError =
  "Could not update status. The application was changed by another reviewer. Refresh the posting and try again.";

async function expectFirstLineAlignment(feedback, wraps) {
  const { delta, lineCount, feedbackRight, rowRight } = await feedback.evaluate((el) => {
    const icon = el.querySelector("svg").getBoundingClientRect();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const text = walker.nextNode();
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = [...range.getClientRects()].filter((rect) => rect.width > 0);
    return {
      delta: icon.top + icon.height / 2 - (lines[0].top + lines[0].height / 2),
      lineCount: lines.length,
      feedbackRight: el.getBoundingClientRect().right,
      rowRight: el.closest("[data-application-id]").getBoundingClientRect().right,
    };
  });
  // Chromium rounds font glyph and SVG bounds differently; allow one CSS pixel.
  expect(Math.abs(delta), "icon center relative to first text line").toBeLessThanOrEqual(1);
  if (wraps) expect(lineCount).toBeGreaterThan(1);
  else expect(lineCount).toBe(1);
  expect(feedbackRight).toBeLessThanOrEqual(rowRight);
}

for (const width of [1280, 390, 320]) {
  test(`recruiter feedback aligns with its first text line at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const recruiter = await createUser(request, true);
    const candidate = await createUser(request);
    const job = await createJob(request, recruiter);
    const application = await createApplication(request, candidate, job);
    await login(page, recruiter);
    const posting = page.getByRole("article").filter({
      has: page.getByRole("heading", { name: job.title, exact: true }),
    });
    await posting.getByRole("button", { name: "View Applicants", exact: true }).click();
    const status = posting.getByRole("combobox", { name: "Application Status", exact: true });
    await status.selectOption("Under Review");
    const success = posting.getByRole("status");
    await expect(success).toHaveText("Status: Under Review");
    await expectFirstLineAlignment(success, false);

    let detail = shortError;
    await page.route(`**/api/applications/${application.id}/status`, async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      await route.fulfill({ status: 409, json: { detail } });
    });
    const error = posting.getByRole("alert");
    await status.selectOption("Offered");
    await expect(error).toHaveText(shortError);
    await expectFirstLineAlignment(error, false);
    detail = longError;
    await status.selectOption("Rejected");
    await expect(error).toHaveText(longError);
    await expectFirstLineAlignment(error, true);
    await expect(status).toHaveValue("Under Review");
  });
}
