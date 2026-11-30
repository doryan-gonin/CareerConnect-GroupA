import JobDeadline from "./JobDeadline";
import { deadlineDisplay } from "../utils/deadline";
import SavedJobButton from "./SavedJobButton";
import type { SavedJob } from "../api/types";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader } from "./ui/card";
import { cn } from "cn";

type Props = {
  savedJob: SavedJob;
  isPending: boolean;
  onRemove: (jobId: number) => void;
  onView: (jobId: number) => void;
};

export default function SavedJobCard({ savedJob, isPending, onRemove, onView }: Props) {
  const { job_id: jobId, job } = savedJob;
  const inactive = !job.is_active || Boolean(deadlineDisplay(job.deadline)?.expired);
  return (
    <Card data-testid="saved-job-item" className={cn(inactive && "border-destructive/40")}>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-heading text-base leading-snug font-medium">{job.title}</h2>
            {inactive && <Badge variant="secondary">Closed</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">{job.company_name}</p>
        </div>
        <SavedJobButton isSaved isPending={isPending} onToggle={() => onRemove(jobId)} />
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{job.location}</p>
        <JobDeadline value={job.deadline} active={!inactive} className="mt-1" />
        {inactive ? (
          <Alert className="mt-3">
            <AlertDescription className="text-xs font-medium">
              This posting is no longer available.
            </AlertDescription>
          </Alert>
        ) : (
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={() => onView(jobId)}
            className="mt-3 h-auto p-0"
          >
            View posting
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
