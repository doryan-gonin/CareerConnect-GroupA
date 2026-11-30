import { expect, test } from "@playwright/test";
import { API, closeJob, createApplication, createJob, createUser, json, login } from "./helpers";

for (const [flow, width, fromAnalytics] of [
  ["withdraw", 320, false],
  ["withdraw", 390, true],
  ["close", 390, false],
  ["reopen", 390, false],
]) {
  test.describe(`${flow} confirmation${fromAnalytics ? " from Analytics" : ""}`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });

    test("cancels safely, prevents duplicate requests, and can retry after failure", async ({
      page,
      request,
    }) => {
      const nativeDialogs = [];
      page.on("dialog", async (dialog) => {
        nativeDialogs.push({ type: dialog.type(), message: dialog.message() });
        await dialog.dismiss();
      });

      const recruiter = await createUser(request, true);
      const candidate = await createUser(request);
      const title = "Frontend Engineer, CareerConnect Labs";
      const job = await createJob(request, recruiter, { title });
      const application = await createApplication(request, candidate, job);
      const withdrawing = flow === "withdraw";
      const closing = flow === "close";
      if (flow === "reopen") await closeJob(request, recruiter, job.id);

      const label = withdrawing ? "Withdraw" : closing ? "Close Job" : "Reopen Job";
      const name = withdrawing
        ? `Withdraw your application for "${title}"?`
        : `${closing ? "Close" : "Reopen"} "${title}"?`;
      const description = withdrawing
        ? "This will remove the application from My Applications."
        : closing
          ? "The posting will become inactive, but its record and applications will be preserved."
          : "The posting will become active and visible to candidates again.";
      const path = withdrawing ? `applications/${application.id}` : `jobs/${job.id}`;
      const method = flow === "reopen" ? "PUT" : "DELETE";
      const initialPostingStatus = closing ? "Active" : "Closed";
      const updatedPostingStatus = closing ? "Closed" : "Active";
      const pendingLabel = withdrawing ? "Withdrawing…" : closing ? "Closing…" : "Reopening…";
      const failure = "The test server could not complete the request.";
      const beforeResponse = Promise.withResolvers();
      let mutations = 0;
      await page.route(`${API}/${path}`, async (route) => {
        if (route.request().method() !== method) return route.continue();
        mutations += 1;
        if (mutations === 1) {
          await beforeResponse.promise;
          await route.fulfill({ status: 503, json: { detail: failure } });
        } else {
          await route.continue();
        }
      });

      async function expectUnchanged() {
        if (withdrawing) {
          const detail = await json(
            await request.get(`${API}/${path}`, { headers: candidate.headers }),
          );
          expect(detail.id).toBe(application.id);
          await expect(trigger).toBeVisible();
        } else {
          const jobs = await json(
            await request.get(`${API}/jobs/mine`, { headers: recruiter.headers }),
          );
          expect(jobs.find(({ id }) => id === job.id)?.is_active).toBe(closing);
          await expect(jobCard.getByText(initialPostingStatus, { exact: true })).toBeVisible();
        }
      }

      await login(page, withdrawing ? candidate : recruiter);
      if (fromAnalytics) {
        await page.getByRole("button", { name: "View analytics", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
      }
      const jobCard = page.locator("article").filter({ hasText: title });
      const trigger = (withdrawing ? page : jobCard).getByRole("button", {
        name: label,
        exact: true,
      });
      const dialog = page.getByRole("alertdialog", { name, exact: true });
      const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
      const confirm = dialog.getByRole("button", { name: label, exact: true });

      try {
        await trigger.tap();
        expect(nativeDialogs).toEqual([]);
        await expect(dialog).toHaveAccessibleDescription(description);
        await expect(cancel).toBeFocused();
        await expect(cancel).toBeInViewport();
        await expect(confirm).toBeInViewport();
        expect(await dialog.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
          (await dialog.boundingBox()).width,
        );
        await cancel.tap();
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();

        await trigger.press("Enter");
        await expect(cancel).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();
        expect(mutations).toBe(0);
        await expectUnchanged();

        await trigger.tap();
        await confirm.tap();
        const pending = dialog.getByRole("button", { name: pendingLabel, exact: true });
        await expect(pending).toBeDisabled();
        await expect(cancel).toBeDisabled();
        await pending.press("Enter");
        await page.keyboard.press("Escape");
        await expect(dialog).toBeVisible();
        await expect.poll(() => mutations).toBe(1);
        beforeResponse.resolve();

        await expect(dialog.getByRole("alert")).toHaveText(
          withdrawing ? failure : `Could not ${flow} "${title}": ${failure}`,
        );
        await expect(confirm).toBeEnabled();
        expect(mutations).toBe(1);
        await expectUnchanged();
        await confirm.tap();
        await expect(dialog).toBeHidden();
        expect(mutations).toBe(2);

        if (withdrawing) {
          await expect(trigger).toHaveCount(0);
          await expect(
            page.getByRole("combobox", { name: "Filter applications by status" }),
          ).toBeFocused();
          await expect(
            page.getByText(`Application for "${title}" withdrawn.`, { exact: true }),
          ).toBeVisible();
          expect(
            (await request.get(`${API}/${path}`, { headers: candidate.headers })).status(),
          ).toBe(404);
        } else {
          await expect(jobCard.getByText(updatedPostingStatus, { exact: true })).toBeVisible();
          await expect(
            jobCard.getByRole("button", {
              name: closing ? "Reopen Job" : "Close Job",
              exact: true,
            }),
          ).toBeFocused();
          const jobs = await json(
            await request.get(`${API}/jobs/mine`, { headers: recruiter.headers }),
          );
          expect(jobs.find(({ id }) => id === job.id)?.is_active).toBe(!closing);
        }
      } finally {
        beforeResponse.resolve();
        expect(nativeDialogs).toEqual([]);
      }
    });
  });
}
