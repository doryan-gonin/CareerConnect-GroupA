import { z } from "zod";
import { PROFILE_FLUENCY_LEVELS, PROFILE_LINK_TYPES } from "./types";
import type {
  AnalyticsResponseByEndpoint,
  AnalyticsResponse,
  Application,
  ApplicationDetail,
  Job,
  JobListResponse,
  Profile,
  RecruiterApplication,
  RecruiterJob,
  RecruiterProfile,
  Resume,
  SavedJob,
  TokenResponse,
  User,
} from "./types";

const dateString = z.string().min(1);

export const jobScheduleSchema = z.enum(["Full-time", "Part-time"]);
export const jobTypeSchema = z.enum([
  "Permanent",
  "Temporary",
  "Contract",
  "Seasonal",
  "Internship",
]);
export const applicationStatusSchema = z.enum([
  "Applied",
  "Under Review",
  "Interview",
  "Offered",
  "Rejected",
]);
export const notificationTypeSchema = z.enum([
  "status_update",
  "interview_invitation",
  "application_received",
  "system",
  "deadline_reminder",
]);
export const interviewRoleSchema = z.enum(["user", "assistant"]);
export const analyticsGranularitySchema = z.enum(["day", "week", "month"]);

export const userSchema: z.ZodType<User> = z
  .object({
    id: z.number(),
    email_address: z.string().email(),
    is_recruiter: z.boolean(),
    created_at: dateString,
  })
  .passthrough();

export const tokenResponseSchema: z.ZodType<TokenResponse> = z
  .object({
    access_token: z.string().min(1),
    token_type: z.string().min(1),
    is_recruiter: z.boolean().optional(),
  })
  .passthrough();

const profileLinkFields = z.object({
  link_type: z.enum(PROFILE_LINK_TYPES),
  url: z.string(),
});
const profileLanguageFields = z.object({
  language: z.string(),
  fluency_level: z.enum(PROFILE_FLUENCY_LEVELS),
});
const datedProfileFields = z.object({
  start_date: z.iso.date().nullish(),
  end_date: z.iso.date().nullish(),
  description: z.string().nullish(),
});
const profileEducationFields = datedProfileFields.extend({
  institution: z.string(),
  degree: z.string(),
  field_of_study: z.string().nullish(),
});
const profileExperienceFields = datedProfileFields.extend({
  company_name: z.string(),
  job_title: z.string(),
});

export const profileLinkSchema = profileLinkFields.extend({ id: z.number() });
export const profileLanguageSchema = profileLanguageFields.extend({ id: z.number() });
export const profileEducationSchema = profileEducationFields.extend({ id: z.number() });
export const profileExperienceSchema = profileExperienceFields.extend({ id: z.number() });

const recruiterFields = {
  company_name: z.string().nullish(),
  job_title: z.string().nullish(),
  location: z.string().nullish(),
  bio: z.string().nullish(),
};

export const recruiterProfileSchema: z.ZodType<RecruiterProfile> = z.object({
  ...recruiterFields,
  user_id: z.number(),
  display_name: z.string(),
  links: profileLinkSchema.array(),
  experience: profileExperienceSchema.array(),
});

export const profileSchema: z.ZodType<Profile> = z
  .object({
    ...recruiterFields,
    id: z.number(),
    user_id: z.number(),
    first_name: z.string(),
    last_name: z.string(),
    last_updated: dateString.nullable().optional(),
    links: profileLinkSchema.array().default([]),
    languages: profileLanguageSchema.array().default([]),
    education: profileEducationSchema.array().default([]),
    experience: profileExperienceSchema.array().default([]),
  })
  .passthrough();

export const resumeSchema: z.ZodType<Resume> = z
  .object({
    id: z.number(),
    user_id: z.number(),
    file_name: z.string().min(1),
    is_default: z.boolean(),
    uploaded_at: dateString,
  })
  .passthrough();

const jobFields = z
  .object({
    id: z.number(),
    recruiter_id: z.number().nullable().optional(),
    title: z.string(),
    company_name: z.string(),
    description: z.string(),
    location: z.string(),
    category: z.string(),
    job_type: jobTypeSchema,
    job_schedule: jobScheduleSchema,
    min_hours_per_week: z.number().nullable().optional(),
    max_hours_per_week: z.number().nullable().optional(),
    salary_min: z.number().nullable().optional(),
    salary_max: z.number().nullable().optional(),
    is_active: z.boolean(),
    posted_at: dateString,
    deadline: dateString.nullable().optional(),
    ai_suggested: z.boolean().optional(),
    suggestion_score: z.number().nullable().optional(),
    suggestion_justification: z.string().nullable().optional(),
  })
  .passthrough();

export const jobSchema: z.ZodType<Job> = jobFields;

export const recruiterJobSchema: z.ZodType<RecruiterJob> = jobFields.extend({
  application_count: z.number().int().nonnegative().default(0),
  latest_application_at: dateString.nullable().default(null),
});

export const savedJobSchema: z.ZodType<SavedJob> = z
  .object({
    id: z.number(),
    user_id: z.number(),
    job_id: z.number(),
    saved_at: dateString,
    job: jobSchema,
  })
  .passthrough();

export const jobListResponseSchema: z.ZodType<JobListResponse> = z
  .object({
    jobs: z.array(jobSchema),
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    total_pages: z.number(),
  })
  .passthrough();

export const applicationSchema: z.ZodType<Application> = z
  .object({
    id: z.number(),
    job_id: z.number(),
    applicant_id: z.number(),
    resume_id: z.number().nullable().optional(),
    cover_letter: z.string().nullable().optional(),
    links: profileLinkFields.array().nullish(),
    languages: profileLanguageFields.array().nullish(),
    education: profileEducationFields.array().nullish(),
    experience: profileExperienceFields.array().nullish(),
    status: applicationStatusSchema,
    applied_at: dateString,
    updated_at: dateString.nullable().optional(),
    updated_by_id: z.number().nullish(),
    updated_by_name: z.string().nullish(),
    updated_by_company: z.string().nullish(),
    updated_by_title: z.string().nullish(),
    message: z.string().nullable().optional(),
  })
  .passthrough();

export const recruiterApplicationSchema: z.ZodType<RecruiterApplication> = applicationSchema.and(
  z.object({
    applicant_name: z.string(),
    applicant_email: z.string().email().nullable().optional(),
    resume_name: z.string().nullable().optional(),
  }),
);

export const applicationDetailSchema: z.ZodType<ApplicationDetail> = applicationSchema.and(
  z.object({
    resume_name: z.string().nullable().optional(),
    job_title: z.string(),
    company_name: z.string(),
    location: z.string(),
    category: z.string(),
    job_type: jobTypeSchema,
    job_schedule: jobScheduleSchema,
  }),
);

export const notificationSchema = z
  .object({
    id: z.number(),
    user_id: z.number(),
    title: z.string(),
    message: z.string(),
    notification_type: notificationTypeSchema,
    is_read: z.boolean(),
    created_at: dateString,
    reference_id: z.number().nullable().optional(),
    reference_type: z.string().nullable().optional(),
  })
  .passthrough();

export const notificationListSchema = z
  .object({
    total_count: z.number(),
    unread_count: z.number(),
    notifications: z.array(notificationSchema),
  })
  .passthrough();

export const interviewMessageSchema = z
  .object({ role: interviewRoleSchema, content: z.string() })
  .passthrough();

export const interviewSessionSummarySchema = z
  .object({
    id: z.number(),
    job_id: z.number(),
    job_title: z.string(),
    company_name: z.string(),
    created_at: dateString,
    updated_at: dateString,
  })
  .passthrough();

export const interviewSessionSchema = interviewSessionSummarySchema.and(
  z.object({ messages: z.array(interviewMessageSchema) }),
);

const applicationAnalyticsSchema = z
  .object({
    start_date: dateString,
    end_date: dateString,
    group_by: analyticsGranularitySchema,
    points: z.array(z.object({ period: dateString, count: z.number() }).passthrough()),
  })
  .passthrough();

const viewAnalyticsSchema = z
  .object({
    start_date: dateString,
    end_date: dateString,
    group_by: analyticsGranularitySchema,
    points: z.array(z.object({ period: dateString, unique_postings: z.number() }).passthrough()),
  })
  .passthrough();

const salaryDistributionSchema = z
  .object({
    start_date: dateString,
    end_date: dateString,
    salary_count: z.number(),
    average_salary: z.number().nullable(),
    minimum_salary: z.number().nullable(),
    maximum_salary: z.number().nullable(),
    standard_deviation: z.number().nullable(),
  })
  .passthrough();

const applicationSummarySchema = z
  .object({
    start_date: dateString,
    end_date: dateString,
    category: z.string().nullable(),
    category_count: z.number(),
    location: z.string().nullable(),
    location_count: z.number(),
  })
  .passthrough();

export const analyticsResponseSchemas: {
  [K in keyof AnalyticsResponseByEndpoint]: z.ZodType<AnalyticsResponse>;
} = {
  applications: applicationAnalyticsSchema,
  searches: applicationAnalyticsSchema,
  views: viewAnalyticsSchema,
  "salary-distribution": salaryDistributionSchema,
  "application-summary": applicationSummarySchema,
};

export const emptyResponseSchema = z.unknown().transform(() => undefined);

export const loginFormSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address."),
    password: z.string().min(1, "Password is required."),
  })
  .strict();

export const signupFormSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address."),
    password: z.string().min(1, "Password is required."),
    confirmPassword: z.string().min(1, "Confirm your password."),
    isRecruiter: z.boolean(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const profileFormSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required."),
    lastName: z.string().trim().min(1, "Last name is required."),
  })
  .strict();

const optionalProfileText = z
  .string()
  .nullish()
  .transform((value) => (value?.trim() ? value : null));
const optionalProfileDate = z
  .union([z.iso.date(), z.literal("")])
  .nullish()
  .transform((value) => value || null);
const datedProfileFormFields = {
  start_date: optionalProfileDate,
  end_date: optionalProfileDate,
  description: optionalProfileText,
};

function validateDateRange(value: { start_date: string | null; end_date: string | null }) {
  return !value.start_date || !value.end_date || value.start_date <= value.end_date;
}

export const profileWebUrlSchema = z.url({ protocol: /^https?$/i });

export const profileLinkFormSchema = profileLinkFields.extend({
  url: z.string().trim().pipe(profileWebUrlSchema),
});
export const profileLanguageFormSchema = profileLanguageFields.extend({
  language: z.string().trim().min(1, "Language is required."),
});
export const profileEducationFormSchema = profileEducationFields
  .extend({
    ...datedProfileFormFields,
    institution: z.string().trim().min(1, "Institution is required."),
    degree: z.string().trim().min(1, "Degree or diploma is required."),
    field_of_study: optionalProfileText,
  })
  .refine(validateDateRange, {
    message: "End date can't be before start date.",
    path: ["end_date"],
  });
export const profileExperienceFormSchema = profileExperienceFields
  .extend({
    ...datedProfileFormFields,
    company_name: z.string().trim().min(1, "Company name is required."),
    job_title: z.string().trim().min(1, "Job title is required."),
  })
  .refine(validateDateRange, {
    message: "End date can't be before start date.",
    path: ["end_date"],
  });

export const applicationFormSchema = z
  .object({
    resumeId: z.number().int().positive(),
    coverLetter: z.string().max(10000).nullable(),
    links: profileLinkFormSchema.array().optional(),
    languages: profileLanguageFormSchema.array().optional(),
    education: profileEducationFormSchema.array().optional(),
    experience: profileExperienceFormSchema.array().optional(),
  })
  .strict();

export const interviewMessageFormSchema = z
  .object({ content: z.string().trim().min(1).max(2000) })
  .strict();

export const interviewSessionFormSchema = z
  .object({ applicationId: z.number().int().positive("Select an application.") })
  .strict();

export const jobFormSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required."),
    company_name: z.string().trim().min(1, "Company name is required."),
    description: z.string().trim().min(1, "Description is required."),
    location: z.string().trim().min(1, "Location is required."),
    category: z.string().trim().min(1, "Category is required."),
    job_type: jobTypeSchema,
    job_schedule: jobScheduleSchema,
    min_hours_per_week: z.number().nonnegative().nullable(),
    max_hours_per_week: z.number().nonnegative().nullable(),
    salary_min: z.number().nonnegative().nullable(),
    salary_max: z.number().nonnegative().nullable(),
    deadline: z.iso.datetime().nullable().optional(),
  })
  .superRefine((value, context) => {
    if (
      value.min_hours_per_week !== null &&
      value.max_hours_per_week !== null &&
      value.min_hours_per_week > value.max_hours_per_week
    ) {
      context.addIssue({
        code: "custom",
        path: ["max_hours_per_week"],
        message: "Maximum hours must be at least the minimum.",
      });
    }
    if (
      value.salary_min !== null &&
      value.salary_max !== null &&
      value.salary_min > value.salary_max
    ) {
      context.addIssue({
        code: "custom",
        path: ["salary_max"],
        message: "Maximum salary must be at least the minimum.",
      });
    }
  });
