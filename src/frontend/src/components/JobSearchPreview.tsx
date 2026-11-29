import type { Ref } from "react";
import { ExternalLink, Sparkles } from "lucide-react";
import type { ApplicationStatus, Job } from "../api/types";
import ApplicationStatusBadge from "./ApplicationStatusBadge";
import MarkdownView from "./MarkdownView";
import SavedJobButton from "./SavedJobButton";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader } from "./ui/card";

export default function JobSearchPreview({
  job,
  headingRef,
  isRecruiter,
  isSaved,
  isPending,
  applicationStatus,
  saveError,
  onToggleSaved,
  onViewJob,
  onApplyJob,
}: {
  job: Job;
  headingRef: Ref<HTMLHeadingElement>;
  isRecruiter: boolean;
  isSaved: boolean;
  isPending: boolean;
  applicationStatus?: ApplicationStatus;
  saveError: string;
  onToggleSaved: () => void;
  onViewJob?: (jobId: number) => void;
  onApplyJob?: (jobId: number) => void;
}) {
  const formatSalary = (value: number | null | undefined) =>
    value == null ? "?" : `$${value.toLocaleString()}`;
  const details = [
    ["Location", job.location],
    ["Job type", `${job.job_type} · ${job.job_schedule}`],
    ["Category", job.category],
    ...(job.salary_min != null || job.salary_max != null
      ? [["Salary", `${formatSalary(job.salary_min)} – ${formatSalary(job.salary_max)}`]]
      : []),
  ];

  return (
    <Card
      role="region"
      aria-labelledby="job-preview-title"
      className="ring-0 border [--card-spacing:--spacing(5)] sm:[--card-spacing:--spacing(6)]"
    >
      <CardHeader className="border-b">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="job-preview-title"
              ref={headingRef}
              tabIndex={-1}
              className="scroll-mt-16 rounded-sm text-xl leading-tight font-semibold tracking-tight wrap-anywhere focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-purple-700 sm:text-2xl"
            >
              {job.title}
            </h2>
            <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{job.company_name}</p>
          </div>
          {!isRecruiter && (
            <div className="shrink-0 [&_button]:size-11 [&_button]:focus-visible:ring-purple-700/45">
              <SavedJobButton isSaved={isSaved} isPending={isPending} onToggle={onToggleSaved} />
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {!isRecruiter && (
            <Button
              type="button"
              onClick={() => onApplyJob?.(job.id)}
              disabled={Boolean(applicationStatus)}
              className="h-11 bg-purple-700 px-4 text-white hover:bg-purple-800 focus-visible:ring-purple-700/35"
            >
              {applicationStatus ? "Already applied" : "Apply"}
            </Button>
          )}
          <Button
            variant="outline"
            nativeButton={false}
            role="link"
            className="h-11 px-3 focus-visible:ring-purple-700/35"
            render={
              <a
                href={`/jobs/${job.id}`}
                onClick={(event) => {
                  if (
                    !onViewJob ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  onViewJob(job.id);
                }}
              />
            }
          >
            <ExternalLink aria-hidden="true" /> Expand
          </Button>
          {applicationStatus && <ApplicationStatusBadge status={applicationStatus} />}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {saveError && (
          <Alert variant="destructive">
            <AlertDescription>{saveError}</AlertDescription>
          </Alert>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-muted/70 px-3 py-3.5 sm:px-4">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 text-sm font-medium tabular-nums wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
        {job.ai_suggested && job.suggestion_justification && (
          <p className="flex items-start gap-2 rounded-lg bg-purple-50 px-3 py-2.5 text-sm leading-relaxed wrap-anywhere text-purple-950">
            <Sparkles aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-purple-800" />
            <span className="min-w-0">
              <strong className="font-semibold">Why this was suggested:</strong>{" "}
              {job.suggestion_justification}
            </span>
          </p>
        )}
        <section aria-labelledby="job-description-heading" className="min-w-0">
          <h3 id="job-description-heading" className="text-base font-semibold">
            Job description
          </h3>
          <MarkdownView content={job.description} className="mt-2 max-w-[68ch] wrap-anywhere" />
        </section>
      </CardContent>
    </Card>
  );
}
