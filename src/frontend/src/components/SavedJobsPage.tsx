import type { Notification } from "../api/types";
import Navbar from "./Navbar";
import SavedJobsSection from "./SavedJobsSection";

type SavedJobsPageProps = {
  token: string;
  onLogout: () => void;
  isLoggingOut: boolean;
  onNavigateDashboard: () => void;
  onNavigateJobs: () => void;
  onViewJob: (id: number) => void;
  onNotificationClick?: (notification: Notification) => void | Promise<void>;
};

export default function SavedJobsPage({
  token,
  onLogout,
  isLoggingOut,
  onNavigateDashboard,
  onNavigateJobs,
  onViewJob,
  onNotificationClick,
}: SavedJobsPageProps) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar
        token={token}
        onLogout={onLogout}
        isLoggingOut={isLoggingOut}
        onBrowseJobs={onNavigateJobs}
        onDashboard={onNavigateDashboard}
        onNotificationClick={onNotificationClick}
      />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold">Saved jobs</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Keep track of roles you may want to apply to.
          </p>
        </div>
        <SavedJobsSection token={token} onBrowseJobs={onNavigateJobs} onViewJob={onViewJob} />
      </main>
    </div>
  );
}
