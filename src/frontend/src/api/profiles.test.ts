import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
import { API_BASE_URL } from "./client";
import {
  addProfileEducation,
  addProfileExperience,
  addProfileLanguage,
  addProfileLink,
  deleteProfileEducation,
  deleteProfileExperience,
  deleteProfileLanguage,
  deleteProfileLink,
  downloadResume,
  getProfile,
  setDefaultResume,
} from "./profiles";

const profile = {
  id: 3,
  user_id: 7,
  first_name: "Ada",
  last_name: "Lovelace",
  last_updated: "2026-11-01",
};
const link = { link_type: "github", url: "https://github.com/ada" } as const;
const language = { language: "English", fluency_level: "Fluent" } as const;
const education = {
  institution: "University",
  degree: "B.Sc.",
  start_date: "2021-01-02",
  end_date: null,
};
const experience = {
  company_name: "Analytical Engine",
  job_title: "Programmer",
  description: "Built **APIs**",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe("profile and resume API", () => {
  let fetchMock: MockInstance<typeof fetch>;

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads the authenticated profile", async () => {
    const enhancedProfile = {
      ...profile,
      links: [{ ...link, id: 1 }],
      languages: [{ ...language, id: 2 }],
      education: [{ ...education, id: 3 }],
      experience: [{ ...experience, id: 4 }],
    };
    fetchMock.mockResolvedValue(jsonResponse(enhancedProfile));

    await expect(getProfile("token")).resolves.toEqual(enhancedProfile);
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE_URL}/api/profiles/me`, {
      method: "GET",
      headers: { Authorization: "Bearer token" },
      signal: undefined,
    });
  });

  it("defaults omitted profile detail lists and rejects malformed detail records", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(profile));
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...profile, links: [{ ...link, id: "1" }] }));

    await expect(getProfile("token")).resolves.toMatchObject({
      links: [],
      languages: [],
      education: [],
      experience: [],
    });
    await expect(getProfile("token")).rejects.toThrow("Invalid response from /api/profiles/me.");
  });

  it.each([
    ["links", link, () => addProfileLink("token", link), deleteProfileLink],
    ["languages", language, () => addProfileLanguage("token", language), deleteProfileLanguage],
    ["education", education, () => addProfileEducation("token", education), deleteProfileEducation],
    [
      "experience",
      experience,
      () => addProfileExperience("token", experience),
      deleteProfileExperience,
    ],
  ] as const)("adds and removes profile %s", async (path, body, add, remove) => {
    const response = { ...body, id: 17 };
    fetchMock.mockResolvedValueOnce(jsonResponse(response, 201));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(add()).resolves.toEqual(response);
    await expect(remove("token", 17)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(1, `${API_BASE_URL}/api/profiles/me/${path}`, {
      method: "POST",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: undefined,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, `${API_BASE_URL}/api/profiles/me/${path}/17`, {
      method: "DELETE",
      headers: { Authorization: "Bearer token" },
      signal: undefined,
    });
  });

  it("sets a default resume", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 4,
          user_id: 7,
          file_name: "resume.pdf",
          uploaded_at: "2026-11-01",
          is_default: true,
        }),
        { status: 200 },
      ),
    );

    await expect(setDefaultResume("token", 4)).resolves.toMatchObject({ id: 4, is_default: true });
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE_URL}/api/profiles/me/resumes/4/default`, {
      method: "PATCH",
      headers: { Authorization: "Bearer token" },
      signal: undefined,
    });
  });

  it("downloads a resume with a safe filename and revokes the object URL", async () => {
    const blob = new Blob(["resume"], { type: "application/pdf" });
    fetchMock.mockResolvedValue(new Response(blob, { status: 200 }));
    const createObjectURL = vi.fn(() => "blob:resume");
    const revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.spyOn(window.URL, "createObjectURL").mockImplementation(createObjectURL);
    vi.spyOn(window.URL, "revokeObjectURL").mockImplementation(revokeObjectURL);

    await downloadResume("token", 9, "ada-resume.pdf");

    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE_URL}/api/profiles/me/resumes/9`, {
      method: "GET",
      headers: { Authorization: "Bearer token" },
      signal: undefined,
    });
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:resume");
  });
});
