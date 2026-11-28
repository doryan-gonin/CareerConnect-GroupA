import { apiRequest } from "./client";
import { applicationDetailSchema, applicationSchema, emptyResponseSchema } from "./schemas";
import type {
  ApplicationDetail,
  ApplicationStatus,
  Application,
  ApplicationSubmission,
} from "./types";

export function submitApplication(token: string, { job_id, ...body }: ApplicationSubmission) {
  return apiRequest(`/api/jobs/${job_id}/apply`, {
    token,
    method: "POST",
    body,
    fallbackError: "Failed to submit application.",
    schema: applicationSchema,
  });
}

export function getMyApplications(
  token: string,
  statusFilter?: ApplicationStatus | string,
  signal?: AbortSignal,
): Promise<ApplicationDetail[]> {
  const query = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
  return apiRequest(`/api/applications/me${query}`, {
    token,
    signal,
    fallbackError: "Failed to load applications.",
    schema: applicationDetailSchema.array(),
  }).then((applications) => applications || []);
}

export function getApplication(token: string, applicationId: number): Promise<ApplicationDetail> {
  return apiRequest(`/api/applications/${applicationId}`, {
    token,
    fallbackError: "Failed to load application.",
    schema: applicationDetailSchema,
  });
}

export async function withdrawApplication(token: string, applicationId: number): Promise<true> {
  await apiRequest(`/api/applications/${applicationId}`, {
    token,
    method: "DELETE",
    fallbackError: "Failed to withdraw application.",
    schema: emptyResponseSchema,
  });
  return true;
}

export type { Application };
