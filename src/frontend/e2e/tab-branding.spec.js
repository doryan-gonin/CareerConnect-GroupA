import { expect, test } from "@playwright/test";
import { createJob, createUser, login } from "./helpers";

const title = "CareerConnect Beta";
const iconPath = "/favicon.svg";

test("beta tab branding is available from the home page and a direct job link", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle(title);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", iconPath);

  const job = await createJob(request, await createUser(request, true));
  await login(page, await createUser(request));
  const response = await page.goto(`/jobs/${job.id}`);
  expect(response.ok()).toBe(true);
  await expect(page.getByRole("heading", { name: job.title, exact: true })).toBeVisible();
  await expect(page).toHaveTitle(title);

  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("href", iconPath);
  const iconUrl = await icon.evaluate((link) => link.href);
  const asset = await request.get(iconUrl);
  expect(asset.ok()).toBe(true);
  expect(asset.headers()["content-type"]).toContain("image/svg+xml");
  await page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
  }, iconUrl);
});
