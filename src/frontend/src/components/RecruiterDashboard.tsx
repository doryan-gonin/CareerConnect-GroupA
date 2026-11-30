import { Check, Plus, TriangleAlert, UserRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getMyJobs,
  closeJob,
  reopenJob,
  getJobApplicants,
  getApplicantResume,
  updateApplicantStatus,
} from "../api/jobs";
import CreateJobForm from "./CreateJobForm";
import ApplicantDetailsDialog from "./ApplicantDetailsDialog";
import ProfileSection from "./ProfileSection";
import JobDeadline from "./JobDeadline";
import EditJobForm from "./EditJobForm";
import ApplicationStatusBadge from "./ApplicationStatusBadge";
import ResumeViewerModal from "./ResumeViewerModal";
import MarkdownView from "./MarkdownView";
import RecruiterStats from "./RecruiterStats";
import { APPLICATION_STATUSES, isApplicationStatus } from "../api/types";
import type {
  ApplicationStatus,
  Job,
  NotificationTarget,
  RecruiterApplication,
  RecruiterJob,
  RecruiterJobSort,
} from "../api/types";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";

type Props = { token: string; notificationTarget?: NotificationTarget | null };
type Feedback = { type: "success" | "error"; message: string };
const applicantSortOptions = ["newest", "oldest", "pipeline", "reverse-pipeline"] as const;
type ApplicantSort = (typeof applicantSortOptions)[number];
type ResumeModalState = {
  isOpen: boolean;
  applicantName: string;
  resumeName: string;
  blob: Blob | null;
  isLoading: boolean;
  error: string;
};

export default function RecruiterDashboard({ token, notificationTarget = null }: Props) {
  const [jobs, setJobs] = useState<RecruiterJob[]>([]);
  const [jobSort, setJobSort] = useState<RecruiterJobSort>("recent_application");
  const [showProfile, setShowProfile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingJobId, setEditingJobId] = useState<number | null>(null);

  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [applicants, setApplicants] = useState<RecruiterApplication[]>([]);
  const [applicantsLoading, setApplicantsLoading] = useState(false);
  const [applicantsError, setApplicantsError] = useState("");
  const [applicantStatuses, setApplicantStatuses] = useState<ApplicationStatus[]>([]);
  const [applicantLanguage, setApplicantLanguage] = useState("");
  const [applicantSort, setApplicantSort] = useState<ApplicantSort>("newest");

  const [closingJobId, setClosingJobId] = useState<number | null>(null);
  const applicantRequestId = useRef(0);
  const handledNotification = useRef<NotificationTarget | null>(null);
  const scrolledNotification = useRef<NotificationTarget | null>(null);
  const resumeRequestId = useRef(0);

  // Status feedback scoped per application: { [applicationId]: { type: 'success' | 'error', message: string } }
  const [statusFeedback, setStatusFeedback] = useState<Record<number, Feedback>>({});
  const feedbackTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const [updatingApplicationId, setUpdatingApplicationId] = useState<number | null>(null);

  // Inline expanded cover letter per application
  const [expandedCoverLetterId, setExpandedCoverLetterId] = useState<number | null>(null);

  // Expanded job description preview per job
  const [expandedDescJobId, setExpandedDescJobId] = useState<number | null>(null);

  // In-app resume viewer modal state
  const [resumeModal, setResumeModal] = useState<ResumeModalState>({
    isOpen: false,
    applicantName: "",
    resumeName: "",
    blob: null,
    isLoading: false,
    error: "",
  });

  // Clean up feedback timers on unmount
  useEffect(() => {
    const timers = feedbackTimers.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  // Load the recruiter's jobs, including inactive jobs.
  useEffect(() => {
    let cancelled = false;

    async function loadJobs() {
      setLoading(true);
      setError("");

      try {
        const data = await getMyJobs(token);

        if (!cancelled) {
          setJobs(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load recruiter jobs.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadJobs();

    return () => {
      cancelled = true;
    };
  }, [token]);

  const sortedJobs = [...jobs].sort((a, b) => {
    if (jobSort === "recent_application") {
      const aLatest = a.latest_application_at ? Date.parse(a.latest_application_at) : -Infinity;
      const bLatest = b.latest_application_at ? Date.parse(b.latest_application_at) : -Infinity;
      if (aLatest !== bLatest) return bLatest - aLatest;
    }
    return Date.parse(b.posted_at) - Date.parse(a.posted_at) || b.id - a.id;
  });
  const activeJobs = jobs.filter((job) => job.is_active);
  const closedJobs = jobs.filter((job) => !job.is_active);

  // Add a newly published job to the dashboard.
  function handleJobCreated(newJob: Job) {
    setJobs((previous) => [
      { ...newJob, application_count: 0, latest_application_at: null },
      ...previous,
    ]);
    setShowCreateForm(false);
    setActionError("");
  }

  // Replace an edited job with the updated backend record.
  function handleJobUpdated(updatedJob: Job) {
    setJobs((previous) =>
      previous.map((job) => (job.id === updatedJob.id ? { ...job, ...updatedJob } : job)),
    );

    setEditingJobId(null);
    setActionError("");
  }

  function handleEditClick(jobId: number) {
    setEditingJobId((previous) => (previous === jobId ? null : jobId));

    setShowCreateForm(false);
  }

  // Close a job using the existing DELETE endpoint.
  async function handleCloseJob(job: Job) {
    if (!job.is_active || closingJobId !== null) {
      return;
    }

    const confirmed = window.confirm(
      `Close "${job.title}"?\n\n` +
        "The posting will become inactive, but its record " +
        "and applications will be preserved.",
    );

    if (!confirmed) {
      return;
    }

    setActionError("");
    setClosingJobId(job.id);

    try {
      await closeJob(token, job.id);

      setJobs((previous) =>
        previous.map((item) => (item.id === job.id ? { ...item, is_active: false } : item)),
      );

      if (editingJobId === job.id) {
        setEditingJobId(null);
      }
    } catch (err) {
      setActionError(
        `Could not close "${job.title}": ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    } finally {
      setClosingJobId(null);
    }
  }

  async function handleReopenJob(job: Job) {
    if (job.is_active || closingJobId !== null) {
      return;
    }

    const confirmed = window.confirm(
      `Reopen "${job.title}"?\n\n` +
        "The posting will become active and visible to candidates again.",
    );

    if (!confirmed) {
      return;
    }

    setActionError("");
    setClosingJobId(job.id);

    try {
      const updatedJob = await reopenJob(token, job.id);

      setJobs((previous) =>
        previous.map((item) => (item.id === job.id ? { ...item, ...updatedJob } : item)),
      );
    } catch (err) {
      setActionError(
        `Could not reopen "${job.title}": ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    } finally {
      setClosingJobId(null);
    }
  }

  // Open the applicants list for the selected job.

  const handleViewApplicants = useCallback(
    async (jobId: number) => {
      const requestId = ++applicantRequestId.current;

      if (selectedJobId === jobId) {
        setSelectedJobId(null);
        setApplicants([]);
        setApplicantsError("");
        setApplicantsLoading(false);
        return;
      }

      setSelectedJobId(jobId);
      setApplicantStatuses([]);
      setApplicantLanguage("");
      setApplicantSort("newest");
      setApplicants([]);
      setApplicantsError("");
      setApplicantsLoading(true);

      try {
        const data = await getJobApplicants(token, jobId);

        if (requestId === applicantRequestId.current) {
          setApplicants(data);
          setJobs((previous) =>
            previous.map((job) =>
              job.id === jobId
                ? {
                    ...job,
                    application_count: data.length,
                    latest_application_at: data[0]?.applied_at ?? null,
                  }
                : job,
            ),
          );
        }
      } catch (err) {
        if (requestId === applicantRequestId.current) {
          setApplicantsError(err instanceof Error ? err.message : "Failed to load applicants.");
        }
      } finally {
        if (requestId === applicantRequestId.current) {
          setApplicantsLoading(false);
        }
      }
    },
    [selectedJobId, token],
  );

  // A recruiter notification carries the application id and its job id. Open
  // that job's applicants panel so the notification lands on the relevant
  // application instead of the generic dashboard.
  useEffect(() => {
    if (!notificationTarget?.jobId || handledNotification.current === notificationTarget) return;

    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      handledNotification.current = notificationTarget;
      if (selectedJobId !== notificationTarget.jobId) {
        void handleViewApplicants(notificationTarget.jobId);
      } else {
        setApplicantStatuses([]);
        setApplicantLanguage("");
      }
    });
    return () => {
      active = false;
    };
  }, [handleViewApplicants, notificationTarget, selectedJobId]);

  useEffect(() => {
    if (
      !notificationTarget?.applicationId ||
      selectedJobId !== notificationTarget.jobId ||
      scrolledNotification.current === notificationTarget
    )
      return;
    const target = document.querySelector(
      `[data-application-id="${notificationTarget.applicationId}"]`,
    );
    if (target) {
      scrolledNotification.current = notificationTarget;
      target.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [notificationTarget, selectedJobId, applicants, applicantStatuses, applicantLanguage]);

  async function handleOpenResumeModal(jobId: number, application: RecruiterApplication) {
    const requestId = ++resumeRequestId.current;
    setResumeModal({
      isOpen: true,
      applicantName: application.applicant_name || `Applicant #${application.applicant_id}`,
      resumeName: application.resume_name || `Resume #${application.resume_id}`,
      blob: null,
      isLoading: true,
      error: "",
    });

    try {
      const blob = await getApplicantResume(token, jobId, application.id);
      if (requestId !== resumeRequestId.current) return;
      setResumeModal((prev) => ({
        ...prev,
        blob,
        isLoading: false,
      }));
    } catch (err) {
      if (requestId !== resumeRequestId.current) return;
      setResumeModal((prev) => ({
        ...prev,
        isLoading: false,
        error: err instanceof Error ? err.message : "Failed to load resume.",
      }));
    }
  }

  function handleCloseResumeModal() {
    resumeRequestId.current += 1;
    setResumeModal({
      isOpen: false,
      applicantName: "",
      resumeName: "",
      blob: null,
      isLoading: false,
      error: "",
    });
  }

  function toggleCoverLetter(applicationId: number) {
    setExpandedCoverLetterId((prev) => (prev === applicationId ? null : applicationId));
  }

  async function handleUpdateApplicationStatus(
    _jobId: number,
    applicationId: number,
    newStatus: ApplicationStatus,
  ) {
    setUpdatingApplicationId(applicationId);

    if (feedbackTimers.current[applicationId]) {
      clearTimeout(feedbackTimers.current[applicationId]);
    }

    try {
      const updatedApplication = await updateApplicantStatus(token, applicationId, newStatus);

      setApplicants((previousApplicants) =>
        previousApplicants.map((application) =>
          application.id === applicationId
            ? {
                ...application,
                status: updatedApplication.status,
                updated_at: updatedApplication.updated_at,
                updated_by_name: updatedApplication.updated_by_name,
              }
            : application,
        ),
      );

      setStatusFeedback((prev) => ({
        ...prev,
        [applicationId]: {
          type: "success",
          message: `Status: ${updatedApplication.status}`,
        },
      }));

      feedbackTimers.current[applicationId] = setTimeout(() => {
        setStatusFeedback((prev) => {
          const next = { ...prev };
          delete next[applicationId];
          return next;
        });
      }, 3500);
    } catch (error) {
      setStatusFeedback((prev) => ({
        ...prev,
        [applicationId]: {
          type: "error",
          message: error instanceof Error ? error.message : "Failed to update",
        },
      }));

      feedbackTimers.current[applicationId] = setTimeout(() => {
        setStatusFeedback((prev) => {
          const next = { ...prev };
          delete next[applicationId];
          return next;
        });
      }, 5000);
    } finally {
      setUpdatingApplicationId(null);
    }
  }

  const languageQuery = applicantLanguage.trim().toLowerCase();
  const visibleApplicants = applicants
    .filter(
      (application) =>
        (applicantStatuses.length === 0 || applicantStatuses.includes(application.status)) &&
        (!languageQuery ||
          application.languages?.some(({ language }) =>
            language.toLowerCase().includes(languageQuery),
          )),
    )
    .sort((a, b) => {
      const dateOrder = Date.parse(a.applied_at) - Date.parse(b.applied_at) || a.id - b.id;
      const pipelineOrder =
        APPLICATION_STATUSES.indexOf(a.status) - APPLICATION_STATUSES.indexOf(b.status);
      switch (applicantSort) {
        case "oldest":
          return dateOrder;
        case "pipeline":
          return pipelineOrder || dateOrder;
        case "reverse-pipeline":
          return -pipelineOrder || -dateOrder;
        default:
          return -dateOrder;
      }
    });

  return (
    <div className="flex flex-col gap-6">
      {/* Dashboard heading */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Recruiter Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Create jobs, manage postings, and review applicants.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            aria-expanded={showProfile}
            aria-controls="recruiter-profile"
            onClick={() => {
              setShowProfile(!showProfile);
              setShowCreateForm(false);
            }}
          >
            <UserRound data-icon="inline-start" aria-hidden="true" /> My Profile
          </Button>
          <Button
            type="button"
            onClick={() => {
              setShowCreateForm((previous) => !previous);
              setShowProfile(false);
              setEditingJobId(null);
            }}
          >
            {showCreateForm ? (
              "Cancel"
            ) : (
              <>
                <Plus data-icon="inline-start" aria-hidden="true" /> Create Job
              </>
            )}
          </Button>
        </div>
      </div>

      {showProfile && (
        <div id="recruiter-profile">
          <ProfileSection token={token} isRecruiter />
        </div>
      )}
      {showCreateForm && (
        <CreateJobForm
          token={token}
          onCreated={handleJobCreated}
          onCancel={() => setShowCreateForm(false)}
        />
      )}

      <RecruiterStats total={jobs.length} active={activeJobs.length} closed={closedJobs.length} />

      {/* Global action errors */}
      {actionError && (
        <Alert variant="destructive">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      {/* Job postings */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
          <div>
            <h2 className="text-lg font-medium">My Job Postings</h2>
            <span className="text-xs text-muted-foreground">
              {jobs.length} {jobs.length === 1 ? "posting" : "postings"}
            </span>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            Sort by
            <select
              value={jobSort}
              aria-label="Sort postings"
              onChange={(event) => {
                setJobSort(event.target.value === "posted_at" ? "posted_at" : "recent_application");
              }}
              className="h-8 rounded-lg border border-input bg-control px-2.5 text-foreground focus-visible:focus-ring"
            >
              <option value="recent_application">Most Recent Applications</option>
              <option value="posted_at">Newest Postings</option>
            </select>
          </label>
        </div>

        {loading && (
          <div className="flex flex-col gap-3" aria-label="Loading jobs">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!loading && !error && jobs.length === 0 && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No job postings yet</EmptyTitle>
              <EmptyDescription>You haven't created any job postings yet.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        {!loading &&
          !error &&
          sortedJobs.map((job) => (
            <article key={job.id}>
              <Card className="p-5 sm:p-6">
                {/* Job header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold">{job.title}</h3>
                      <Badge variant={job.is_active ? "default" : "secondary"}>
                        {job.is_active ? "Active" : "Closed"}
                      </Badge>
                    </div>

                    <p className="mt-1 text-xs text-muted-foreground">
                      {job.company_name} · {job.location} · Job ID #{job.id}
                    </p>
                    <JobDeadline value={job.deadline} active={job.is_active} className="mt-2" />
                    <p className="mt-2 text-xs text-muted-foreground">
                      {job.application_count}{" "}
                      {job.application_count === 1 ? "application" : "applications"}
                      {job.latest_application_at && (
                        <>
                          {" "}
                          · Latest:{" "}
                          <time dateTime={job.latest_application_at}>
                            {new Date(job.latest_application_at).toLocaleString()}
                          </time>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* Specifications Grid */}
                <div className="my-4 grid grid-cols-2 gap-3 rounded-lg bg-muted p-3.5 text-xs sm:grid-cols-4">
                  <div>
                    <span className="text-muted-foreground">Category:</span>
                    <p className="font-medium">{job.category || "—"}</p>
                  </div>

                  <div>
                    <span className="text-muted-foreground">Job Type:</span>
                    <p className="font-medium">{job.job_type || "—"}</p>
                  </div>

                  <div>
                    <span className="text-muted-foreground">Schedule:</span>
                    <p className="font-medium">{job.job_schedule || "—"}</p>
                  </div>

                  <div>
                    <span className="text-muted-foreground">Work Hours:</span>
                    <p className="font-medium">
                      {job.min_hours_per_week != null || job.max_hours_per_week != null
                        ? `${job.min_hours_per_week ?? "N/A"} – ${job.max_hours_per_week ?? "N/A"} hrs/wk`
                        : "N/A"}
                    </p>
                  </div>

                  <div className="col-span-2 sm:col-span-4">
                    <span className="text-muted-foreground">Salary Range:</span>
                    <p className="font-medium">
                      {job.salary_min != null || job.salary_max != null
                        ? `$${job.salary_min?.toLocaleString() ?? "N/A"} – $${job.salary_max?.toLocaleString() ?? "N/A"} CAD`
                        : "N/A"}
                    </p>
                  </div>
                </div>

                {/* Job action buttons */}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleEditClick(job.id)}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs sm:text-sm font-medium text-primary-foreground transition hover:bg-primary-hover focus-visible:focus-ring"
                  >
                    {editingJobId === job.id ? "Cancel Editing" : "Edit Job"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleViewApplicants(job.id)}
                    className={`rounded-md border px-3 py-1.5 text-xs sm:text-sm font-medium transition focus-visible:focus-ring ${
                      selectedJobId === job.id
                        ? "border-selection-border bg-accent text-accent-foreground"
                        : "border-input bg-control hover:bg-muted"
                    }`}
                  >
                    {selectedJobId === job.id ? "Hide Applicants" : "View Applicants"}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDescJobId((prev) => (prev === job.id ? null : job.id))
                    }
                    className={`rounded-md border px-3 py-1.5 text-xs sm:text-sm font-medium transition focus-visible:focus-ring ${
                      expandedDescJobId === job.id
                        ? "border-selection-border bg-accent text-accent-foreground"
                        : "border-input bg-control hover:bg-muted"
                    }`}
                  >
                    {expandedDescJobId === job.id ? "Hide Description" : "View Description"}
                  </button>

                  {job.is_active ? (
                    <button
                      type="button"
                      onClick={() => handleCloseJob(job)}
                      disabled={closingJobId !== null}
                      className="rounded-md border border-destructive-border bg-destructive-surface px-3 py-1.5 text-xs sm:text-sm font-medium text-destructive transition hover:bg-destructive-hover focus-visible:focus-ring disabled:opacity-50"
                    >
                      {closingJobId === job.id ? "Closing…" : "Close Job"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleReopenJob(job)}
                      disabled={closingJobId !== null}
                      className="rounded-md border border-success-border bg-success-surface px-3 py-1.5 text-xs sm:text-sm font-medium text-success transition hover:bg-success-hover focus-visible:focus-ring disabled:opacity-50"
                    >
                      {closingJobId === job.id ? "Reopening…" : "Reopen Job"}
                    </button>
                  )}
                </div>

                {/* Expanded Job Description preview */}
                {expandedDescJobId === job.id && (
                  <div className="mt-4 rounded-lg border bg-muted p-4">
                    <div className="flex items-center justify-between border-b pb-2 mb-3">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Job Description
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Formatted Markdown Preview
                      </span>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      <MarkdownView content={job.description} />
                    </div>
                  </div>
                )}

                {/* Edit Job form */}
                {editingJobId === job.id && (
                  <div className="mt-4 border-t pt-3">
                    <EditJobForm
                      key={job.id}
                      token={token}
                      job={job}
                      onUpdated={handleJobUpdated}
                      onCancel={() => setEditingJobId(null)}
                    />
                  </div>
                )}

                {/* Applicants section */}
                {selectedJobId === job.id && (
                  <div className="mt-5 border-t pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h4 className="text-sm font-semibold">
                        Applicants for {job.title}
                        {!applicantsLoading && applicants.length > 0 && (
                          <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                            {applicants.length}
                          </span>
                        )}
                      </h4>
                    </div>

                    {applicantsLoading && (
                      <div className="py-4 text-center text-xs text-muted-foreground">
                        Loading applicants…
                      </div>
                    )}

                    {applicantsError && (
                      <p
                        role="alert"
                        className="mb-3 rounded-md bg-destructive-surface p-2.5 text-xs text-destructive"
                      >
                        {applicantsError}
                      </p>
                    )}

                    {applicants.length > 0 && (
                      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-lg border bg-muted/40 p-3">
                        <fieldset className="min-w-0 basis-full">
                          <legend className="mb-1 text-xs font-medium">Filter by status</legend>
                          <div className="flex flex-wrap gap-1.5">
                            {APPLICATION_STATUSES.map((status) => {
                              const selected = applicantStatuses.includes(status);
                              return (
                                <Button
                                  key={status}
                                  type="button"
                                  size="sm"
                                  variant={selected ? "default" : "outline"}
                                  aria-pressed={selected}
                                  onClick={() => {
                                    setApplicantStatuses((previous) =>
                                      selected
                                        ? previous.filter((item) => item !== status)
                                        : [...previous, status],
                                    );
                                  }}
                                >
                                  {status}
                                </Button>
                              );
                            })}
                          </div>
                        </fieldset>
                        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium">
                          Filter by language
                          <Input
                            value={applicantLanguage}
                            maxLength={80}
                            onChange={(event) => setApplicantLanguage(event.target.value)}
                            placeholder="e.g. French"
                          />
                        </label>
                        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium">
                          Sort applicants
                          <select
                            className="h-8 max-w-full rounded-lg border border-input bg-control px-2.5 text-sm focus-visible:focus-ring"
                            value={applicantSort}
                            onChange={(event) => {
                              const value = applicantSortOptions.find(
                                (option) => option === event.target.value,
                              );
                              if (value) setApplicantSort(value);
                            }}
                          >
                            <option value="newest">Newest applications</option>
                            <option value="oldest">Oldest applications</option>
                            <option value="pipeline">Pipeline: Applied first</option>
                            <option value="reverse-pipeline">Pipeline: Rejected first</option>
                          </select>
                        </label>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setApplicantStatuses([]);
                            setApplicantLanguage("");
                            setApplicantSort("newest");
                          }}
                        >
                          Reset applicant filters
                        </Button>
                        <p aria-live="polite" className="basis-full text-xs text-muted-foreground">
                          Showing {visibleApplicants.length} of {applicants.length}
                        </p>
                      </div>
                    )}

                    {!applicantsLoading && !applicantsError && applicants.length === 0 && (
                      <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
                        No applicants yet.
                      </p>
                    )}

                    {applicants.length > 0 && visibleApplicants.length === 0 && (
                      <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
                        No applicants match these filters.
                      </p>
                    )}
                    {!applicantsLoading && !applicantsError && visibleApplicants.length > 0 && (
                      <div className="max-h-80 overflow-y-auto divide-y divide-border rounded-md border bg-card text-card-foreground">
                        {visibleApplicants.map((application) => (
                          <div
                            key={application.id}
                            data-application-id={application.id}
                            className="p-3 transition hover:bg-muted/70"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                              {/* Left: Applicant details */}
                              <div className="flex min-w-0 items-center gap-2">
                                <ApplicationStatusBadge status={application.status} />
                                <span className="truncate text-sm font-medium">
                                  {application.applicant_name ||
                                    `Applicant #${application.applicant_id}`}
                                </span>
                                {application.applicant_email && (
                                  <span
                                    className="hidden text-xs text-muted-foreground sm:inline truncate max-w-[200px]"
                                    title={application.applicant_email}
                                  >
                                    · {application.applicant_email}
                                  </span>
                                )}
                                <span className="text-xs text-muted-foreground">
                                  · {new Date(application.applied_at).toLocaleDateString()}
                                </span>
                              </div>

                              {/* Right: Actions & Status */}
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                {/* Scoped status feedback notice */}
                                {statusFeedback[application.id] && (
                                  <span
                                    role={
                                      statusFeedback[application.id].type === "error"
                                        ? "alert"
                                        : "status"
                                    }
                                    className={`inline-flex max-w-xs items-start gap-1 rounded px-2 py-0.5 text-xs/4 font-medium ${
                                      statusFeedback[application.id].type === "error"
                                        ? "bg-destructive-surface text-destructive"
                                        : "bg-success-surface text-success"
                                    }`}
                                  >
                                    <span className="grid h-[1lh] shrink-0 place-items-center">
                                      {statusFeedback[application.id].type === "success" ? (
                                        <Check aria-hidden="true" className="size-3" />
                                      ) : (
                                        <TriangleAlert aria-hidden="true" className="size-3" />
                                      )}
                                    </span>
                                    <span className="min-w-0 wrap-anywhere">
                                      {statusFeedback[application.id].message}
                                    </span>
                                  </span>
                                )}

                                <label
                                  htmlFor={`application-status-${application.id}`}
                                  className="sr-only"
                                >
                                  Application Status
                                </label>
                                <select
                                  id={`application-status-${application.id}`}
                                  aria-label="Application Status"
                                  value={application.status}
                                  onChange={(event) => {
                                    const status = event.target.value;
                                    if (isApplicationStatus(status)) {
                                      void handleUpdateApplicationStatus(
                                        job.id,
                                        application.id,
                                        status,
                                      );
                                    }
                                  }}
                                  disabled={updatingApplicationId === application.id}
                                  className="h-8 rounded-lg border border-input bg-control px-2.5 text-xs focus-visible:focus-ring disabled:opacity-50"
                                >
                                  <option value="Applied">Applied</option>
                                  <option value="Under Review">Under Review</option>
                                  <option value="Interview">Interview</option>
                                  <option value="Offered">Offered</option>
                                  <option value="Rejected">Rejected</option>
                                </select>

                                <ApplicantDetailsDialog application={application} />

                                {application.resume_id != null && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenResumeModal(job.id, application)}
                                    className="rounded-md border border-input bg-control px-2.5 py-1 text-xs font-medium transition hover:bg-accent hover:text-accent-foreground focus-visible:focus-ring"
                                  >
                                    View Resume
                                  </button>
                                )}

                                {application.cover_letter && (
                                  <button
                                    type="button"
                                    onClick={() => toggleCoverLetter(application.id)}
                                    className={`rounded-md border px-2 py-1 text-xs font-medium transition focus-visible:focus-ring ${
                                      expandedCoverLetterId === application.id
                                        ? "border-selection-border bg-accent text-accent-foreground"
                                        : "border-input bg-control hover:bg-muted"
                                    }`}
                                  >
                                    {expandedCoverLetterId === application.id
                                      ? "Hide Letter"
                                      : "Cover Letter"}
                                  </button>
                                )}
                              </div>
                            </div>

                            {application.updated_by_name && (
                              <p className="mt-2 text-xs text-muted-foreground wrap-anywhere">
                                Updated by {application.updated_by_name}
                              </p>
                            )}

                            {/* Expanded Cover Letter */}
                            {expandedCoverLetterId === application.id && (
                              <div className="mt-2.5 rounded-md border bg-muted p-3 text-xs">
                                <p className="mb-1 font-semibold">Cover Letter:</p>
                                <p className="whitespace-pre-wrap text-muted-foreground">
                                  {application.cover_letter}
                                </p>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            </article>
          ))}
      </section>

      {/* In-app Resume Viewer Modal */}
      <ResumeViewerModal
        isOpen={resumeModal.isOpen}
        onClose={handleCloseResumeModal}
        pdfBlob={resumeModal.blob}
        applicantName={resumeModal.applicantName}
        resumeName={resumeModal.resumeName}
        isLoading={resumeModal.isLoading}
        error={resumeModal.error}
      />
    </div>
  );
}
