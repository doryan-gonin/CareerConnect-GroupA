import { MapPin, Sparkles } from "lucide-react";
import { cn } from "cn";
import type { ApplicationStatus, Job } from "../api/types";
import ApplicationStatusBadge from "./ApplicationStatusBadge";
import SavedJobButton from "./SavedJobButton";
import { Badge } from "./ui/badge";

export default function JobListCard({
  job,
  isSelected,
  isRecruiter,
  isSaved,
  isPending,
  applicationStatus,
  onSelect,
  onToggleSaved,
}: {
  job: Job;
  isSelected: boolean;
  isRecruiter: boolean;
  isSaved: boolean;
  isPending: boolean;
  applicationStatus?: ApplicationStatus;
  onSelect: (job: Job, trigger: HTMLButtonElement) => void;
  onToggleSaved: () => void;
}) {
  return (
    <li
      data-testid="job-card"
      className={cn(
        "group relative grid min-w-0 gap-2 rounded-xl border bg-card px-4 py-3.5 text-card-foreground transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-purple-700 hover:border-purple-400",
        isSelected && "border-purple-600 bg-purple-50/70",
        !isRecruiter && "pr-16",
      )}
    >
      <div className="min-w-0">
        <h3 className="text-base leading-snug font-semibold wrap-anywhere">
          <button
            type="button"
            aria-pressed={isSelected}
            onClick={(event) => onSelect(job, event.currentTarget)}
            className="cursor-pointer text-left after:absolute after:inset-0 after:rounded-xl focus-visible:underline focus-visible:underline-offset-3 group-hover:text-purple-800"
          >
            {job.title}
          </button>
        </h3>
        <p className="mt-0.5 text-sm wrap-anywhere text-muted-foreground">{job.company_name}</p>
      </div>
      {!isRecruiter && (
        <div className="absolute top-3 right-3 [&_button]:size-11 [&_button]:focus-visible:ring-purple-700/45">
          <SavedJobButton isSaved={isSaved} isPending={isPending} onToggle={onToggleSaved} />
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs wrap-anywhere text-muted-foreground">
        <span className="inline-flex min-w-0 items-center gap-1">
          <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{job.location}</span>
        </span>
        <span aria-hidden="true">·</span>
        <span>{job.job_schedule}</span>
      </p>
      {(job.ai_suggested || applicationStatus) && (
        <div className="flex flex-wrap items-center gap-2">
          {job.ai_suggested && (
            <Badge variant="secondary" className="bg-purple-100 text-purple-900">
              <Sparkles aria-hidden="true" /> AI suggested
            </Badge>
          )}
          {applicationStatus && <ApplicationStatusBadge status={applicationStatus} />}
        </div>
      )}
      {job.ai_suggested && job.suggestion_justification && (
        <p className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
          {job.suggestion_justification}
        </p>
      )}
    </li>
  );
}
