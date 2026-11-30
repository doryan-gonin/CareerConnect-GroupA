export type ISODateString = string;

export type JobSchedule = "Full-time" | "Part-time";
export type JobType = "Permanent" | "Temporary" | "Contract" | "Seasonal" | "Internship";
export type JobSortBy =
  | "posted_at"
  | "salary_max"
  | "salary_min"
  | "max_hours_per_week"
  | "deadline"
  | "suggestion";
export type JobSortOrder = "asc" | "desc";
export type ApplicationStatus = "Applied" | "Under Review" | "Interview" | "Offered" | "Rejected";
export type NotificationType =
  | "status_update"
  | "interview_invitation"
  | "application_received"
  | "system"
  | "deadline_reminder";
export type InterviewRole = "user" | "assistant";
export type AnalyticsGranularity = "day" | "week" | "month";

export const APPLICATION_STATUSES = [
  "Applied",
  "Under Review",
  "Interview",
  "Offered",
  "Rejected",
] as const satisfies readonly ApplicationStatus[];

export function isApplicationStatus(value: string): value is ApplicationStatus {
  return APPLICATION_STATUSES.some((status) => status === value);
}

export function isJobSchedule(value: string): value is JobSchedule {
  return value === "Full-time" || value === "Part-time";
}

export function isJobType(value: string): value is JobType {
  return (
    value === "Permanent" ||
    value === "Temporary" ||
    value === "Contract" ||
    value === "Seasonal" ||
    value === "Internship"
  );
}

export interface User {
  id: number;
  email_address: string;
  is_recruiter: boolean;
  created_at: ISODateString;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  is_recruiter?: boolean;
}

export const PROFILE_LINK_TYPES = ["github", "linkedin", "personal_website"] as const;
export const PROFILE_FLUENCY_LEVELS = ["Basic", "Intermediate", "Fluent", "Native"] as const;

export type ProfileLinkType = (typeof PROFILE_LINK_TYPES)[number];
export type ProfileFluencyLevel = (typeof PROFILE_FLUENCY_LEVELS)[number];

export const PROFILE_LINK_LABELS: Record<ProfileLinkType, string> = {
  github: "GitHub",
  linkedin: "LinkedIn",
  personal_website: "Personal Website",
};

export interface ProfileLinkInput {
  link_type: ProfileLinkType;
  url: string;
}

export interface ProfileLanguageInput {
  language: string;
  fluency_level: ProfileFluencyLevel;
}

export interface ProfileEducationInput {
  institution: string;
  degree: string;
  field_of_study?: string | null;
  start_date?: ISODateString | null;
  end_date?: ISODateString | null;
  description?: string | null;
}

export interface ProfileExperienceInput {
  company_name: string;
  job_title: string;
  start_date?: ISODateString | null;
  end_date?: ISODateString | null;
  description?: string | null;
}

export type ProfileLink = ProfileLinkInput & { id: number };
export type ProfileLanguage = ProfileLanguageInput & { id: number };
export type ProfileEducation = ProfileEducationInput & { id: number };
export type ProfileExperience = ProfileExperienceInput & { id: number };

export interface ProfileDetails {
  links: ProfileLink[];
  languages: ProfileLanguage[];
  education: ProfileEducation[];
  experience: ProfileExperience[];
}

export interface ApplicationProfileSnapshot {
  links?: ProfileLinkInput[] | null;
  languages?: ProfileLanguageInput[] | null;
  education?: ProfileEducationInput[] | null;
  experience?: ProfileExperienceInput[] | null;
}

export interface RecruiterFields {
  company_name?: string | null;
  job_title?: string | null;
  location?: string | null;
  bio?: string | null;
}

export interface RecruiterProfile
  extends RecruiterFields, Pick<ProfileDetails, "links" | "experience"> {
  user_id: number;
  display_name: string;
}

export interface Profile extends ProfileDetails, RecruiterFields {
  id: number;
  user_id: number;
  first_name: string;
  last_name: string;
  last_updated?: ISODateString | null;
}

export interface ProfileUpdate extends RecruiterFields {
  first_name?: string;
  last_name?: string;
}

export interface Resume {
  id: number;
  user_id: number;
  file_name: string;
  is_default: boolean;
  uploaded_at: ISODateString;
}

export interface Job {
  id: number;
  recruiter_id?: number | null;
  title: string;
  company_name: string;
  description: string;
  location: string;
  category: string;
  job_type: JobType;
  job_schedule: JobSchedule;
  min_hours_per_week?: number | null;
  max_hours_per_week?: number | null;
  salary_min?: number | null;
  salary_max?: number | null;
  is_active: boolean;
  posted_at: ISODateString;
  deadline?: ISODateString | null;
  ai_suggested?: boolean;
  suggestion_score?: number | null;
  suggestion_justification?: string | null;
}

export interface RecruiterJob extends Job {
  application_count: number;
  latest_application_at: ISODateString | null;
}

export type RecruiterJobSort = "recent_application" | "posted_at";

export interface SavedJob {
  id: number;
  user_id: number;
  job_id: number;
  saved_at: ISODateString;
  job: Job;
}

export interface JobListResponse {
  jobs: Job[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
}

export interface JobCreate {
  title: string;
  company_name: string;
  description: string;
  location: string;
  category: string;
  job_type?: JobType;
  job_schedule?: JobSchedule;
  min_hours_per_week?: number | null;
  max_hours_per_week?: number | null;
  salary_min?: number | null;
  salary_max?: number | null;
  deadline?: ISODateString | null;
}

export type JobUpdate = Partial<JobCreate> & {
  is_active?: boolean;
};

export interface Application extends ApplicationProfileSnapshot {
  id: number;
  job_id: number;
  applicant_id: number;
  resume_id?: number | null;
  cover_letter?: string | null;
  status: ApplicationStatus;
  applied_at: ISODateString;
  updated_at?: ISODateString | null;
  updated_by_id?: number | null;
  updated_by_name?: string | null;
  updated_by_company?: string | null;
  updated_by_title?: string | null;
  message?: string | null;
}

export interface RecruiterApplication extends Application {
  applicant_name: string;
  applicant_email?: string | null;
  resume_name?: string | null;
}

export interface ApplicationDetail extends Application {
  resume_name?: string | null;
  job_title: string;
  company_name: string;
  location: string;
  category: string;
  job_type: JobType;
  job_schedule: JobSchedule;
}

export interface ApplicationInput extends ApplicationProfileSnapshot {
  resume_id?: number | null;
  cover_letter?: string | null;
}

export type ApplicationSubmission = ApplicationInput & { job_id: number; resume_id: number };

export interface Notification {
  id: number;
  user_id: number;
  title: string;
  message: string;
  notification_type: NotificationType;
  is_read: boolean;
  created_at: ISODateString;
  reference_id?: number | null;
  reference_type?: string | null;
}

export interface NotificationList {
  total_count: number;
  unread_count: number;
  notifications: Notification[];
}

export interface NotificationTarget {
  applicationId: number;
  jobId: number;
}

export interface InterviewMessage {
  role: InterviewRole;
  content: string;
}

export interface InterviewSessionSummary {
  id: number;
  job_id: number;
  job_title: string;
  company_name: string;
  created_at: ISODateString;
  updated_at: ISODateString;
}

export interface InterviewSession extends InterviewSessionSummary {
  messages: InterviewMessage[];
}

export interface AnalyticsPoint {
  period: ISODateString;
  count: number;
}

export interface ViewAnalyticsPoint {
  period: ISODateString;
  unique_postings: number;
}

export interface ApplicationAnalyticsResponse {
  start_date: ISODateString;
  end_date: ISODateString;
  group_by: AnalyticsGranularity;
  points: AnalyticsPoint[];
}

export interface SearchAnalyticsResponse extends ApplicationAnalyticsResponse {}

export interface ViewAnalyticsResponse {
  start_date: ISODateString;
  end_date: ISODateString;
  group_by: AnalyticsGranularity;
  points: ViewAnalyticsPoint[];
}

export interface SalaryDistributionResponse {
  start_date: ISODateString;
  end_date: ISODateString;
  salary_count: number;
  average_salary: number | null;
  minimum_salary: number | null;
  maximum_salary: number | null;
  standard_deviation: number | null;
}

export interface ApplicationSummaryResponse {
  start_date: ISODateString;
  end_date: ISODateString;
  category: string | null;
  category_count: number;
  location: string | null;
  location_count: number;
}

export interface AnalyticsResponseByEndpoint {
  applications: ApplicationAnalyticsResponse;
  searches: SearchAnalyticsResponse;
  views: ViewAnalyticsResponse;
  "salary-distribution": SalaryDistributionResponse;
  "application-summary": ApplicationSummaryResponse;
}

export type AnalyticsResponse = AnalyticsResponseByEndpoint[keyof AnalyticsResponseByEndpoint];
