import { expect, test } from "@playwright/test";
import { API, createJob, createUser, json, login } from "./helpers";

const candidateName = "Avery Longsyntheticsurnamewithoutanybreaksforthepreviewlayout";
const resumeName = "synthetic-portfolio-resume-with-a-deliberately-long-name.pdf";

// An actual PDF with a cross-reference table and three pages, containing only synthetic text.
function makeResumePdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 3 /Kids [4 0 R 6 0 R 8 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (let page = 1; page <= 3; page += 1) {
    const content = `BT /F1 24 Tf 50 720 Td (Synthetic resume - page ${page} of 3) Tj ET\n`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${3 + 2 * page} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    );
  }
  let document = "%PDF-1.4\n";
  const entries = ["0000000000 65535 f "];
  for (const [index, object] of objects.entries()) {
    entries.push(`${String(document.length).padStart(10, "0")} 00000 n `);
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = document.length;
  document += `xref\n0 ${entries.length}\n${entries.join("\n")}\ntrailer\n<< /Size ${entries.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document, "ascii");
}

async function openApplicants(page, request) {
  const recruiter = await createUser(request, true);
  const candidate = await createUser(request);
  const job = await createJob(request, recruiter);
  await json(
    await request.put(`${API}/profiles/me`, {
      headers: candidate.headers,
      data: { first_name: "Avery", last_name: candidateName.slice(6) },
    }),
  );
  const resume = await json(
    await request.post(`${API}/profiles/me/resumes`, {
      headers: candidate.headers,
      multipart: {
        file: { name: resumeName, mimeType: "application/pdf", buffer: makeResumePdf() },
      },
    }),
  );
  const application = await json(
    await request.post(`${API}/jobs/${job.id}/apply`, {
      headers: candidate.headers,
      data: { resume_id: resume.id },
    }),
  );
  await login(page, recruiter);
  const posting = page.getByRole("article").filter({ hasText: job.title });
  await posting.getByRole("button", { name: "View Applicants" }).click();
  return {
    trigger: posting.getByRole("button", { name: "View Resume" }),
    url: new URL(`${API}/jobs/${job.id}/applications/${application.id}/resume`).pathname,
  };
}

test("recruiter can access the résumé and actions across preview breakpoints", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { trigger } = await openApplicants(page, request);
  // Force the native-preview layout seam regardless of whether headless Chromium ships a viewer.
  await page.evaluate(() => Object.defineProperty(navigator, "pdfViewerEnabled", { value: true }));
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: `Resume — ${candidateName}` });
  const frame = dialog.frameLocator("iframe").owner();
  await expect(frame).toBeVisible();

  for (const width of [1440, 639, 640, 390, 320]) {
    const height = width < 400 ? 664 : 900;
    await page.setViewportSize({ width, height });
    const [popup, box] = await frame.evaluate((element) => {
      const bounds = (node) => node.getBoundingClientRect().toJSON();
      return [bounds(element.closest('[role="dialog"]')), bounds(element)];
    });
    expect(popup.width, `preview width at ${width}px`).toBeCloseTo(Math.min(width - 32, 896), 0);
    expect(popup.y).toBeGreaterThanOrEqual(15);
    expect(popup.y + popup.height).toBeLessThanOrEqual(height - 15);
    expect(box.width).toBeCloseTo(popup.width, 0);
    expect(box.y).toBeGreaterThan(popup.y);
    expect(box.height).toBeGreaterThan(popup.height * 0.65);
    expect(box.y + box.height, `frame bottom at ${width}px`).toBeLessThanOrEqual(
      popup.y + popup.height + 1,
    );
    for (const name of ["Download PDF", "Open in new tab", "Close modal"]) {
      const action = dialog.getByRole(name === "Close modal" ? "button" : "link", { name });
      const actionBox = await action.boundingBox();
      expect(actionBox.x).toBeGreaterThan(popup.x);
      expect(actionBox.x + actionBox.width).toBeLessThan(popup.x + popup.width);
      expect(actionBox.y + actionBox.height).toBeLessThanOrEqual(box.y);
    }
  }
  await expect(dialog.getByText(/preview is blank or incomplete/i)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close modal" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("résumé viewer announces loading and errors, closes with keyboard, and offers local PDF fallbacks", async ({
  page,
  request,
}) => {
  const { trigger, url } = await openApplicants(page, request);
  await page.evaluate(() => Object.defineProperty(navigator, "pdfViewerEnabled", { value: false }));
  let releaseRequest;
  const gate = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  const matchesResume = (target) => target.pathname === url;
  await page.route(matchesResume, async (route) => {
    await gate;
    await route.fulfill({ status: 503, json: { detail: "Preview temporarily unavailable." } });
  });

  await trigger.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("status")).toHaveText("Loading resume…");
  await expect(dialog.getByRole("link", { name: "Download PDF" })).toHaveCount(0);
  releaseRequest();
  await expect(dialog.getByRole("alert")).toContainText("Preview temporarily unavailable.");
  await dialog.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.unroute(matchesResume);
  await trigger.press("Enter");
  await expect(dialog.getByText(/does not support inline PDF preview/i)).toBeVisible();
  await expect(dialog.locator("iframe")).toHaveCount(0);
  const newTab = dialog.getByRole("link", { name: "Open in new tab" });
  await expect(newTab).toHaveAttribute("href", /^blob:/);
  await expect(newTab).toHaveAttribute("target", "_blank");
  await expect(newTab).toHaveAttribute("rel", /noopener/);
  const download = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "Download PDF" }).press("Enter");
  expect((await download).suggestedFilename()).toBe(resumeName);
  await dialog.getByRole("button", { name: "Close modal" }).press("Enter");
  await expect(trigger).toBeFocused();
});
