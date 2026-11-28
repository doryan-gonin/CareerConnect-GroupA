import type {
  ProfileDetails,
  ProfileEducationInput,
  ProfileExperienceInput,
  ProfileLanguageInput,
  ProfileLinkInput,
} from "../api/types";

export const EMPTY_PROFILE_LANGUAGE: ProfileLanguageInput = {
  language: "",
  fluency_level: "Fluent",
};
export const EMPTY_PROFILE_EDUCATION: ProfileEducationInput = { institution: "", degree: "" };
export const EMPTY_PROFILE_EXPERIENCE: ProfileExperienceInput = { company_name: "", job_title: "" };

export type DraftRow<T> = { id: string; value: T };

export type ApplicationProfileDraft = {
  links: DraftRow<ProfileLinkInput>[];
  languages: DraftRow<ProfileLanguageInput>[];
  education: DraftRow<ProfileEducationInput>[];
  experience: DraftRow<ProfileExperienceInput>[];
};

function profileToRows<T extends { id: number }>(items: T[]) {
  return items.map(({ id, ...value }) => ({ id: `profile-${id}`, value }));
}

export function createApplicationProfileDraft(profile: ProfileDetails): ApplicationProfileDraft {
  return {
    links: profileToRows(profile.links),
    languages: profileToRows(profile.languages),
    education: profileToRows(profile.education),
    experience: profileToRows(profile.experience),
  };
}
