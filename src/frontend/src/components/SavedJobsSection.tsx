import { useCallback, useState } from "react";
import { getSavedJobs, unsaveJob } from "../api/jobs";
import { useAsyncResource } from "../hooks/useAsyncResource";
import SavedJobCard from "./SavedJobCard";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { Skeleton } from "./ui/skeleton";

type SavedJobsSectionProps = {
  token: string;
  onBrowseJobs: () => void;
  onViewJob: (id: number) => void;
};

export default function SavedJobsSection({
  token,
  onBrowseJobs,
  onViewJob,
}: SavedJobsSectionProps) {
  const [error, setError] = useState("");
  const [isRemoving, setIsRemoving] = useState(false);
  const loadSavedJobs = useCallback((signal: AbortSignal) => getSavedJobs(token, signal), [token]);
  const {
    data,
    error: loadError,
    isLoading,
    reload,
  } = useAsyncResource(loadSavedJobs, [loadSavedJobs], Boolean(token));
  const savedJobs = data ?? [];

  async function removeSavedJob(jobId: number) {
    setError("");
    setIsRemoving(true);
    try {
      await unsaveJob(token, jobId);
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to remove saved job.");
    } finally {
      setIsRemoving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="saved-jobs-section">
      {(error || loadError) && (
        <Alert variant="destructive">
          <AlertDescription>{error || loadError?.message}</AlertDescription>
        </Alert>
      )}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2" aria-label="Loading saved jobs">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : !loadError && savedJobs.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>You have no saved jobs yet.</EmptyTitle>
            <EmptyDescription>Use the bookmark on a job listing to save it here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" onClick={onBrowseJobs}>
              Browse jobs
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {savedJobs.map((savedJob) => (
            <SavedJobCard
              key={savedJob.job_id}
              savedJob={savedJob}
              isPending={isRemoving}
              onRemove={(jobId) => void removeSavedJob(jobId)}
              onView={onViewJob}
            />
          ))}
        </div>
      )}
    </div>
  );
}
