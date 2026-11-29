import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createResume, createUser, login } from "./helpers";

const profileDetails = [
  {
    name: "link",
    shown: "https://example.com/portfolio",
    remove: "Personal Website",
    fields: { URL: "https://example.com/portfolio" },
    choice: { label: "Link type", option: "Personal Website" },
  },
  {
    name: "language",
    shown: "Spanish — Fluent",
    remove: "Spanish",
    fields: { Language: "Spanish" },
    choice: { label: "Fluency level", option: "Fluent" },
  },
  {
    name: "education",
    shown: "Diploma in Web Development",
    remove: "Diploma at Example College",
    fields: {
      Institution: "Example College",
      "Degree / Diploma": "Diploma",
      "Field of study (optional)": "Web Development",
      "Start date (optional)": "2020-09-01",
      "End date (optional)": "2022-06-01",
    },
  },
  {
    name: "experience",
    shown: "Web Developer at Example Studio",
    remove: "Web Developer at Example Studio",
    fields: { "Job title": "Web Developer", "Company name": "Example Studio" },
  },
];

for (const detail of profileDetails) {
  test(`candidate can add and remove a saved profile ${detail.name}`, async ({ page, request }) => {
    await login(page, await createUser(request));

    const add = page.getByRole("button", { name: `Add ${detail.name}`, exact: true });
    await add.click();
    const form = page.getByRole("form", { name: `Add ${detail.name}`, exact: true });
    if (detail.choice) {
      await form.getByLabel(detail.choice.label, { exact: true }).click();
      await page.getByRole("option", { name: detail.choice.option, exact: true }).click();
    }
    for (const [label, value] of Object.entries(detail.fields)) {
      await form.getByLabel(label, { exact: true }).fill(value);
    }
    await form.getByRole("button", { name: `Save ${detail.name}`, exact: true }).click();

    const entry = page.getByText(detail.shown, { exact: true });
    await expect(entry).toBeVisible();
    await page.reload();
    await expect(entry).toBeVisible();
    await page.getByRole("button", { name: `Remove ${detail.remove}`, exact: true }).click();
    await expect(entry).toHaveCount(0);
    await page.reload();
    await expect(add).toBeVisible();
    await expect(entry).toHaveCount(0);
  });
}

test("candidate can download a resume, change the default, and delete it", async ({
  page,
  request,
}) => {
  const candidate = await createUser(request);
  const original = await createResume(request, candidate);
  await login(page, candidate);

  const updatedName = "portfolio-resume.pdf";
  const updatedPdf = Buffer.from("%PDF-1.4\n% Synthetic portfolio resume\n%%EOF");
  await page.getByLabel("Upload a resume (PDF, up to 5MB)", { exact: true }).setInputFiles({
    name: updatedName,
    mimeType: "application/pdf",
    buffer: updatedPdf,
  });
  await page.getByRole("button", { name: "Upload resume", exact: true }).click();

  const resumeRow = (name) =>
    page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
  const originalRow = resumeRow(original.file_name);
  const updatedRow = resumeRow(updatedName);
  await expect(originalRow.getByText("Default", { exact: true })).toBeVisible();
  await updatedRow.getByRole("button", { name: "Set default", exact: true }).click();
  await expect(updatedRow.getByText("Default", { exact: true })).toBeVisible();
  await page.reload();
  await expect(updatedRow.getByText("Default", { exact: true })).toBeVisible();
  await expect(originalRow.getByRole("button", { name: "Set default", exact: true })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    updatedRow.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(updatedName);
  expect(await readFile(await download.path())).toEqual(updatedPdf);

  await updatedRow.getByRole("button", { name: "Delete", exact: true }).click();
  const confirmation = page.getByRole("alertdialog", { name: "Delete resume?", exact: true });
  await expect(confirmation).toContainText(updatedName);
  await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(updatedRow).toHaveCount(0);
  await page.reload();
  await expect(originalRow.getByText("Default", { exact: true })).toBeVisible();
  await expect(updatedRow).toHaveCount(0);
});
