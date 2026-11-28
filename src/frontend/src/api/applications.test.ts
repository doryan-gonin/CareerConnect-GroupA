import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { getApplication, submitApplication } from "./applications";
import { API_BASE_URL } from "./client";
import { applicationFormSchema } from "./schemas";
import type { ApplicationSubmission } from "./types";

const snapshot = {
  links: [{ link_type: "github" as const, url: "https://github.com/ada" }],
  languages: [],
  education: [{ institution: "University", degree: "B.Sc.", end_date: null }],
  experience: [
    { job_title: "Programmer", company_name: "Analytical Engine", description: "Built **APIs**" },
  ],
};

const application = {
  id: 41,
  job_id: 13,
  applicant_id: 7,
  resume_id: 3,
  applied_at: "2026-11-01T08:00:00Z",
  status: "Applied",
  ...snapshot,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => vi.restoreAllMocks());

describe("application profile snapshots", () => {
  it("sends included entries and empty lists for details the applicant removed", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(application, 201));
    const submission: ApplicationSubmission = {
      job_id: 13,
      resume_id: 3,
      cover_letter: null,
      ...snapshot,
    };

    await expect(submitApplication("token", submission)).resolves.toMatchObject(snapshot);
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE_URL}/api/jobs/13/apply`, {
      method: "POST",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify({ resume_id: 3, cover_letter: null, ...snapshot }),
      signal: undefined,
    });
  });

  it("preserves application snapshots in detail responses and accepts older rows with null snapshots", async () => {
    const details = {
      job_title: "Developer",
      company_name: "Acme",
      location: "Remote",
      category: "Technology",
      job_type: "Permanent",
      job_schedule: "Full-time",
    };
    const older = { links: null, languages: null, education: null, experience: null };
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ ...application, ...details }))
      .mockResolvedValueOnce(json({ ...application, ...details, ...older }));

    await expect(getApplication("token", 41)).resolves.toMatchObject(snapshot);
    await expect(getApplication("token", 41)).resolves.toMatchObject(older);
  });

  it("normalizes blank dates, removes profile IDs, and keeps descriptions as Markdown", () => {
    const result = applicationFormSchema.parse({
      resumeId: 3,
      coverLetter: null,
      education: [
        {
          id: 9,
          institution: "University ",
          degree: "B.Sc.",
          start_date: "2021-01-02",
          end_date: "",
        },
      ],
      experience: snapshot.experience,
    });

    expect(result.education).toEqual([
      {
        institution: "University",
        degree: "B.Sc.",
        field_of_study: null,
        start_date: "2021-01-02",
        end_date: null,
        description: null,
      },
    ]);
    expect(result.experience?.[0]?.description).toBe("Built **APIs**");
  });

  it("rejects non-web URLs and invalid date ranges", () => {
    const result = applicationFormSchema.safeParse({
      resumeId: 3,
      coverLetter: null,
      links: [{ link_type: "github", url: "mailto:hey@example.com" }],
      education: [{ ...snapshot.education[0], start_date: "2022-01-01", end_date: "2021-01-01" }],
    });

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ["links", 0, "url"],
      ["education", 0, "end_date"],
    ]);
  });
});
