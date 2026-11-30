import { ArrowLeft, CircleAlert, CircleCheck, FileUp, Send } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, MouseEvent } from "react";
import { getMyApplications } from "../api/applications";
import { getCurrentUser } from "../api/auth";
import { getProfile, getResumes, updateProfile, uploadResume } from "../api/profiles";
import { applicationFormSchema } from "../api/schemas";
import type { ApplicationSubmission, Job, Profile, Resume, User } from "../api/types";
import ApplicationProfileDetails from "./ApplicationProfileDetails";
import { createApplicationProfileDraft } from "./profileDetailDrafts";
import type { ApplicationProfileDraft } from "./profileDetailDrafts";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "./ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Spinner } from "./ui/spinner";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_RESUMES = 5;

type ApplicationFormProps = {
  token: string;
  job: Job;
  onBack: () => void;
  onViewApplications?: () => void;
  onSubmitApplication: (input: ApplicationSubmission) => Promise<unknown>;
};

type ResumeList = { status: "loading" | "failed" | "ready"; items: Resume[] };
type UploadState = { status: "idle" | "uploading" | "uploaded" | "failed"; message: string };
type SubmissionState =
  | { status: "idle" | "submitting" | "submitted" }
  | { status: "failed"; message: string };

function parseApplication(resumeId: string, draft: ApplicationProfileDraft | null) {
  return applicationFormSchema.safeParse({
    resumeId: Number(resumeId),
    coverLetter: null,
    ...(draft && {
      links: draft.links.map((row) => row.value),
      languages: draft.languages.map((row) => row.value),
      education: draft.education.map((row) => row.value),
      experience: draft.experience.map((row) => row.value),
    }),
  });
}

function ApplicationForm({
  token,
  job,
  onBack,
  onViewApplications,
  onSubmitApplication,
}: ApplicationFormProps) {
  const [resumes, setResumes] = useState<ResumeList>({ status: "loading", items: [] });
  const [resumeRetry, setResumeRetry] = useState(0);
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [upload, setUpload] = useState<UploadState>({ status: "idle", message: "" });
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileDraft, setProfileDraft] = useState<ApplicationProfileDraft | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const [account, setAccount] = useState<User | null>(null);
  const [accountLoading, setAccountLoading] = useState(true);
  const [applicationCheck, setApplicationCheck] = useState<"checking" | "applied" | "new">(
    "checking",
  );
  const [submission, setSubmission] = useState<SubmissionState>({ status: "idle" });
  const [validationAttempts, setValidationAttempts] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadButtonRef = useRef<HTMLButtonElement>(null);
  const resumeSelectRef = useRef<HTMLButtonElement>(null);
  const resumeRetryRef = useRef<HTMLButtonElement>(null);
  const confirmationRef = useRef<HTMLHeadingElement>(null);
  const submitErrorRef = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const uploading = useRef(false);

  const isSubmitting = submission.status === "submitting";
  const isUploading = upload.status === "uploading";
  const submitted = submission.status === "submitted";
  const alreadyApplied = applicationCheck === "applied";
  const profileName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");
  const validation =
    validationAttempts > 0 ? parseApplication(selectedResumeId, profileDraft) : undefined;
  const resumeOptions = resumes.items.map((resume) => ({
    value: String(resume.id),
    label: `${resume.file_name}${resume.is_default ? " (Default)" : ""}`,
  }));
  const hasResume = resumeOptions.some((option) => option.value === selectedResumeId);
  const canUpload = resumes.status === "ready" && resumes.items.length < MAX_RESUMES;

  useEffect(() => {
    let active = true;
    getResumes(token).then(
      (data) => {
        if (!active) return;
        setResumes({ status: "ready", items: data });
        const preferred = data.find((resume) => resume.is_default) ?? data[0];
        setSelectedResumeId(String(preferred?.id ?? ""));
      },
      () => {
        if (active) setResumes({ status: "failed", items: [] });
      },
    );
    return () => {
      active = false;
    };
  }, [token, resumeRetry]);

  useEffect(() => {
    let active = true;
    getProfile(token)
      .then((data) => {
        if (!active) return;
        setProfile(data);
        setProfileDraft(createApplicationProfileDraft(data));
      })
      .catch(() => {
        /* A missing profile snapshot is still supported by the application API. */
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    let active = true;
    getCurrentUser(token)
      .then((data) => {
        if (active) setAccount(data);
      })
      .catch(() => {
        /* The unavailable email is shown in the read-only account field. */
      })
      .finally(() => {
        if (active) setAccountLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    let active = true;
    getMyApplications(token)
      .then((applications) => {
        if (active) {
          setApplicationCheck(
            applications.some((application) => application.job_id === job.id) ? "applied" : "new",
          );
        }
      })
      .catch(() => {
        // A failed check must not block applying: the server still rejects duplicates.
        if (active) setApplicationCheck("new");
      });
    return () => {
      active = false;
    };
  }, [token, job.id]);

  useLayoutEffect(() => {
    if (validationAttempts > 0) {
      formRef.current
        ?.querySelector<HTMLElement>('[data-application-profile] [aria-invalid="true"]')
        ?.focus();
    }
  }, [validationAttempts]);

  useLayoutEffect(() => {
    if (submission.status === "submitted") confirmationRef.current?.focus();
    if (submission.status === "failed") submitErrorRef.current?.focus();
  }, [submission]);

  useLayoutEffect(() => {
    if (
      (upload.status === "uploaded" || upload.status === "failed") &&
      document.activeElement === document.body
    ) {
      const target = uploadButtonRef.current?.disabled
        ? resumeSelectRef.current
        : uploadButtonRef.current;
      target?.focus();
    }
  }, [upload]);

  useLayoutEffect(() => {
    if (resumeRetry === 0 || document.activeElement !== document.body) return;
    if (resumes.status === "failed") resumeRetryRef.current?.focus();
    if (resumes.status === "ready") (resumeSelectRef.current ?? uploadButtonRef.current)?.focus();
  }, [resumes.status, resumeRetry]);

  function refreshResumes() {
    setUpload({ status: "idle", message: "" });
    setResumes({ status: "loading", items: [] });
    setResumeRetry((count) => count + 1);
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !canUpload || submitting.current || uploading.current) return;

    if (
      !file.name.toLowerCase().endsWith(".pdf") ||
      (file.type && file.type !== "application/pdf")
    ) {
      setUpload({ status: "failed", message: "Choose a PDF file." });
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setUpload({ status: "failed", message: "Choose a PDF that is 5 MB or smaller." });
      return;
    }

    uploading.current = true;
    setUpload({ status: "uploading", message: "Uploading resume…" });
    try {
      const uploaded = await uploadResume(token, file, false);
      // If the refresh fails, the upload still succeeded and returned a usable resume.
      const items = await getResumes(token).catch(() => [...resumes.items, uploaded]);
      setResumes({ status: "ready", items });
      setSelectedResumeId(String(uploaded.id));
      setUpload({
        status: "uploaded",
        message: `“${uploaded.file_name}” was uploaded and selected.`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Choose a file and try again.";
      setUpload({ status: "failed", message: `Resume not uploaded. ${message}` });
    } finally {
      uploading.current = false;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      applicationCheck !== "new" ||
      submission.status === "submitted" ||
      profileLoading ||
      !hasResume ||
      resumes.status !== "ready" ||
      submitting.current ||
      uploading.current
    )
      return;

    const parsed = parseApplication(selectedResumeId, profileDraft);
    if (!parsed.success) {
      setSubmission({ status: "idle" });
      setValidationAttempts((attempts) => attempts + 1);
      return;
    }

    submitting.current = true;
    setValidationAttempts(0);
    setSubmission({ status: "submitting" });
    try {
      const fullName = (nameEdit ?? profileName).trim();
      if (fullName && fullName !== profileName) {
        const [firstName, ...rest] = fullName.split(/\s+/);
        await updateProfile(token, { firstName, lastName: rest.join(" ") });
      }

      const { resumeId, coverLetter, ...snapshot } = parsed.data;
      await onSubmitApplication({
        job_id: job.id,
        resume_id: resumeId,
        cover_letter: coverLetter,
        ...snapshot,
      });
      setSubmission({ status: "submitted" });
    } catch (err: unknown) {
      setSubmission({
        status: "failed",
        message: err instanceof Error ? err.message : "The server did not accept the application.",
      });
    } finally {
      submitting.current = false;
    }
  }

  function openApplications(event: MouseEvent<HTMLAnchorElement>) {
    if (
      !onViewApplications ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    onViewApplications();
  }

  const submitDisabled =
    profileLoading || isSubmitting || isUploading || resumes.status !== "ready" || !hasResume;
  const uploadError = upload.status === "failed";

  return (
    <Card className="mx-auto max-w-3xl">
      <CardHeader>
        <Button type="button" variant="ghost" onClick={onBack} className="mb-1 w-fit">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" /> Back to Posting
        </Button>
        <h1
          ref={confirmationRef}
          tabIndex={-1}
          className="scroll-mt-4 text-2xl font-semibold tracking-tight"
        >
          {submitted
            ? "Application Submitted"
            : alreadyApplied
              ? "Already Applied"
              : "Submit Your Application"}
        </h1>
        {applicationCheck === "new" && !submitted && (
          <CardDescription>
            Check your information, attach a resume, then submit your application.
          </CardDescription>
        )}
      </CardHeader>

      <CardContent>
        <div className="grid gap-0.5 rounded-lg bg-secondary px-4 py-3 text-secondary-foreground">
          <p className="text-base font-semibold wrap-anywhere">{job.title}</p>
          <p className="text-sm wrap-anywhere">
            {[job.company_name, job.location].filter(Boolean).join(" · ")}
          </p>
        </div>

        {applicationCheck === "checking" ? (
          <p role="status" className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner aria-hidden="true" /> Checking application status…
          </p>
        ) : submitted || alreadyApplied ? (
          <Alert className="mt-4" role="status">
            <CircleCheck aria-hidden="true" />
            <AlertDescription>
              <p>
                {submitted
                  ? "Your application was submitted successfully!"
                  : "You have already submitted an application for this job."}
              </p>
              <p>
                Track its status in{" "}
                <a href="/dashboard" onClick={openApplications}>
                  My Applications
                </a>{" "}
                on your dashboard.
              </p>
            </AlertDescription>
          </Alert>
        ) : (
          <form
            ref={formRef}
            noValidate
            onSubmit={handleSubmit}
            className="mt-6 flex flex-col gap-6"
          >
            <section aria-labelledby="applicant-information">
              <h2 id="applicant-information" className="mb-3 text-lg font-medium">
                1. Check Your Information
              </h2>
              <FieldGroup>
                <Field data-disabled={profileLoading || isSubmitting}>
                  <FieldLabel htmlFor="applicant-name">Full Name</FieldLabel>
                  <Input
                    id="applicant-name"
                    name="name"
                    autoComplete="name"
                    value={nameEdit ?? profileName}
                    onChange={(event) => setNameEdit(event.target.value)}
                    aria-describedby="applicant-name-help"
                    placeholder={profileLoading ? "Loading name…" : "Your full name"}
                    disabled={profileLoading || isSubmitting}
                  />
                  <FieldDescription id="applicant-name-help">
                    If you change your name here, it will also be saved to your profile.
                  </FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="applicant-email">Email Address</FieldLabel>
                  <Input
                    id="applicant-email"
                    name="email"
                    autoComplete="email"
                    type="email"
                    value={account?.email_address ?? ""}
                    aria-describedby="applicant-email-help"
                    placeholder={accountLoading ? "Loading email…" : "Email unavailable"}
                    readOnly
                  />
                  <FieldDescription id="applicant-email-help">
                    This is the email on your account.
                  </FieldDescription>
                </Field>
              </FieldGroup>
            </section>

            <section aria-labelledby="applicant-resume" className="flex flex-col gap-3">
              <h2 id="applicant-resume" className="text-lg font-medium">
                2. Attach a Resume
              </h2>
              <FieldGroup className="gap-3">
                <Field data-disabled={resumes.status !== "ready" || isSubmitting || isUploading}>
                  <FieldLabel
                    id="application-resume-label"
                    htmlFor={resumeOptions.length ? "application-resume" : undefined}
                  >
                    Resume (required)
                  </FieldLabel>
                  {resumes.status === "loading" ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-sm text-muted-foreground"
                    >
                      <Spinner aria-hidden="true" /> Loading resumes…
                    </p>
                  ) : resumes.status === "failed" ? (
                    <Alert variant="destructive">
                      <CircleAlert aria-hidden="true" />
                      <AlertDescription>
                        Couldn’t load your resumes. Try loading them again before submitting.
                      </AlertDescription>
                    </Alert>
                  ) : !resumeOptions.length ? (
                    <Empty className="items-start gap-0 border p-3 text-left">
                      <EmptyHeader className="items-start gap-1">
                        <EmptyTitle>No resume on your profile</EmptyTitle>
                        <EmptyDescription>Upload a PDF to continue.</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <Select
                      value={selectedResumeId}
                      items={resumeOptions}
                      required
                      disabled={isSubmitting || isUploading}
                      onValueChange={(value) => {
                        setSelectedResumeId(value ?? "");
                        setUpload({ status: "idle", message: "" });
                      }}
                    >
                      <SelectTrigger
                        ref={resumeSelectRef}
                        id="application-resume"
                        aria-labelledby="application-resume-label"
                        className="w-full min-w-0 [&_[data-slot=select-value]]:min-w-0"
                      >
                        <SelectValue placeholder="Select a resume">
                          {(value) => (
                            <span className="truncate">
                              {resumeOptions.find((option) => option.value === value)?.label ??
                                "Select a resume"}
                            </span>
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {resumeOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              <span className="truncate">{option.label}</span>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  )}
                </Field>
                {resumes.status === "failed" ? (
                  <Button
                    ref={resumeRetryRef}
                    type="button"
                    variant="outline"
                    className="self-start"
                    onClick={refreshResumes}
                  >
                    Retry Loading Resumes
                  </Button>
                ) : (
                  resumes.status === "ready" && (
                    <Field
                      data-invalid={uploadError}
                      data-disabled={isSubmitting || isUploading || !canUpload}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,application/pdf"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <div>
                        <Button
                          ref={uploadButtonRef}
                          type="button"
                          variant="outline"
                          aria-describedby={
                            uploadError
                              ? "resume-upload-help resume-upload-error"
                              : "resume-upload-help"
                          }
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isUploading || isSubmitting || !canUpload}
                          className="min-h-11"
                        >
                          {isUploading ? (
                            <Spinner data-icon="inline-start" aria-hidden="true" />
                          ) : (
                            <FileUp data-icon="inline-start" aria-hidden="true" />
                          )}
                          {isUploading ? "Uploading resume…" : "Upload Resume"}
                        </Button>
                      </div>
                      <FieldDescription id="resume-upload-help">
                        {canUpload
                          ? "PDF only, up to 5 MB. Uploading saves the PDF to your profile and selects it for this application."
                          : "You’ve reached the 5-resume limit. Choose a saved resume, or manage your resumes from the dashboard."}
                      </FieldDescription>
                      <FieldError id="resume-upload-error">
                        {uploadError ? upload.message : null}
                      </FieldError>
                      <p role="status" className="text-sm text-muted-foreground empty:sr-only">
                        {uploadError ? "" : upload.message}
                      </p>
                    </Field>
                  )
                )}
              </FieldGroup>
            </section>

            {profileDraft && (
              <ApplicationProfileDetails
                draft={profileDraft}
                onChange={setProfileDraft}
                issues={validation?.error?.issues}
                disabled={isSubmitting}
              />
            )}
            {!profileLoading && !profileDraft && (
              <Alert role="status">
                <AlertDescription>
                  Couldn’t load your profile details for review. You can still apply using the
                  details saved on your profile.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-2">
              {submission.status === "failed" && (
                <Alert
                  ref={submitErrorRef}
                  variant="destructive"
                  tabIndex={-1}
                  className="scroll-mt-4"
                >
                  <CircleAlert aria-hidden="true" />
                  <AlertTitle>Couldn’t Submit Your Application</AlertTitle>
                  <AlertDescription>
                    <p className="wrap-anywhere">{submission.message}</p>
                    <p>Your entries are still here. Review the message before trying again.</p>
                  </AlertDescription>
                </Alert>
              )}
              <Button type="submit" disabled={submitDisabled} className="min-h-11 w-full">
                {isSubmitting ? (
                  <Spinner data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <Send data-icon="inline-start" aria-hidden="true" />
                )}
                {isSubmitting ? "Submitting application…" : "Submit Application"}
              </Button>
              <p role="status" className="text-sm text-muted-foreground empty:sr-only">
                {isSubmitting
                  ? "Sending your application. Please wait."
                  : isUploading
                    ? "Wait for the resume upload to finish before submitting."
                    : resumes.status === "failed"
                      ? "Reload your resumes before submitting."
                      : resumes.status === "loading" || profileLoading
                        ? "Loading your application details…"
                        : !hasResume
                          ? "Attach a resume to submit your application."
                          : ""}
              </p>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default ApplicationForm;
