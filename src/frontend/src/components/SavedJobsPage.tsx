import SavedJobsSection from "./SavedJobsSection";

type SavedJobsPageProps = {
  token: string;
  onNavigateJobs: () => void;
  onViewJob: (id: number) => void;
};

export default function SavedJobsPage({ token, onNavigateJobs, onViewJob }: SavedJobsPageProps) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Saved jobs</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Keep track of roles you may want to apply to.
        </p>
      </div>
      <SavedJobsSection token={token} onBrowseJobs={onNavigateJobs} onViewJob={onViewJob} />
    </div>
  );
}
