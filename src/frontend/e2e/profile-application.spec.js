import { expect, test } from "@playwright/test";
import { API, createJob, createResume, createUser, json, login } from "./helpers";

test("editing profile details for an application does not change the saved profile", async ({
  page,
  request,
}) => {
  const candidate = await createUser(request);
  const recruiter = await createUser(request, true);
  const job = await createJob(request, recruiter);
  await createResume(request, candidate);
  const profilePath = `${API}/profiles/me`;
  await json(
    await request.post(`${profilePath}/languages`, {
      headers: candidate.headers,
      data: { language: "French", fluency_level: "Native" },
    }),
  );
  await login(page, candidate);
  await page.goto(`/jobs/${job.id}/apply`);

  const language = page.getByLabel("Language", { exact: true });
  await expect(language).toHaveValue("French");
  await language.fill("Spanish");
  await page.getByRole("button", { name: "Submit Application", exact: true }).click();
  await expect(page.getByText("Your application was submitted successfully!")).toBeVisible();

  const [applications, profile] = await Promise.all([
    request.get(`${API}/applications/me`, { headers: candidate.headers }).then(json),
    request.get(profilePath, { headers: candidate.headers }).then(json),
  ]);
  expect(applications).toHaveLength(1);
  expect(applications[0].languages).toEqual([{ language: "Spanish", fluency_level: "Native" }]);
  expect(profile.languages).toMatchObject([{ language: "French", fluency_level: "Native" }]);
});
