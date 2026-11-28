import { Tabs } from "@base-ui/react/tabs";
import ApplicationsSection from "./ApplicationsSection";
import ProfileSection from "./ProfileSection";
import ResumeSection from "./ResumeSection";
import SavedJobsSection from "./SavedJobsSection";
import { Button } from "./ui/button";

type LoggedInScreenProps = {
  token: string;
  onViewAnalytics: () => void;
  onViewJob: (jobId: number) => void;
  onBrowseJobs: () => void;
};

const tabClassName =
  "rounded-t-md border-b-2 border-transparent px-4 py-2 text-sm font-medium text-muted-foreground data-active:border-primary data-active:text-foreground focus-visible:outline-ring";

function LoggedInScreen({ token, onViewAnalytics, onViewJob, onBrowseJobs }: LoggedInScreenProps) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Manage your personal profile, uploaded resumes, and job applications.
          </p>
        </div>
        <Button type="button" onClick={onViewAnalytics}>
          View analytics
        </Button>
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <ProfileSection token={token} />
        <ResumeSection token={token} />
      </div>
      <Tabs.Root defaultValue="applications" className="flex flex-col gap-3">
        <Tabs.List aria-label="Dashboard sections" className="flex gap-1 border-b">
          <Tabs.Tab value="applications" className={tabClassName}>
            My Applications
          </Tabs.Tab>
          <Tabs.Tab value="saved" className={tabClassName}>
            Saved Jobs
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="applications">
          <ApplicationsSection token={token} />
        </Tabs.Panel>
        <Tabs.Panel value="saved">
          <SavedJobsSection token={token} onBrowseJobs={onBrowseJobs} onViewJob={onViewJob} />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}

export default LoggedInScreen;
