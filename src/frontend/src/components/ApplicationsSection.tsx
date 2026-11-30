import { useCallback, useRef, useState } from "react";
import { getMyApplications, withdrawApplication } from "../api/applications";
import { useAsyncResource } from "../hooks/useAsyncResource";
import ActionConfirmationDialog from "./ActionConfirmationDialog";
import ApplicationListItem from "./ApplicationListItem";
import type { ApplicationDetail, ApplicationStatus } from "../api/types";
import { Alert, AlertDescription } from "./ui/alert";
import { Card, CardContent, CardHeader } from "./ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { Skeleton } from "./ui/skeleton";

const STATUS_OPTIONS: ApplicationStatus[] = [
  "Applied",
  "Under Review",
  "Interview",
  "Offered",
  "Rejected",
];

function ApplicationsSection({ token }: { token: string }) {
  const [statusFilter, setStatusFilter] = useState("");
  const [withdrawal, setWithdrawal] = useState<{
    application: ApplicationDetail;
    trigger: HTMLButtonElement;
  } | null>(null);
  const [success, setSuccess] = useState("");
  const filterRef = useRef<HTMLSelectElement>(null);

  const loadApplications = useCallback(
    (signal: AbortSignal) => getMyApplications(token, statusFilter || undefined, signal),
    [statusFilter, token],
  );
  const {
    data: loadedApplications,
    error: loadError,
    isLoading,
    reload,
  } = useAsyncResource<ApplicationDetail[]>(loadApplications, [loadApplications], Boolean(token));
  const applications = loadedApplications ?? [];

  async function handleWithdraw(application: ApplicationDetail) {
    setSuccess("");
    await withdrawApplication(token, application.id);
    setSuccess(`Application for "${application.job_title}" withdrawn.`);
    reload();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
        <h2 className="font-heading text-base leading-snug font-medium">My Applications</h2>
        <select
          ref={filterRef}
          aria-label="Filter applications by status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="h-8 w-44 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {success && (
          <Alert>
            <AlertDescription>{success}</AlertDescription>
          </Alert>
        )}

        {loadError && (
          <Alert variant="destructive">
            <AlertDescription>{loadError.message}</AlertDescription>
          </Alert>
        )}

        {isLoading ? (
          <Empty role="status" aria-label="Loading applications" className="min-h-28 border">
            <Skeleton className="h-4 w-2/3 motion-reduce:animate-none" />
            <Skeleton className="h-3 w-1/2 motion-reduce:animate-none" />
          </Empty>
        ) : applications.length === 0 ? (
          <Empty className="min-h-28 border">
            <EmptyHeader>
              <EmptyTitle>
                {statusFilter
                  ? `No applications with status "${statusFilter}".`
                  : "No applications submitted yet."}
              </EmptyTitle>
              <EmptyDescription>
                {statusFilter
                  ? "Try another status filter to see more applications."
                  : "Applications you submit will appear here."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y rounded-lg border">
            {applications.map((application) => (
              <ApplicationListItem
                key={application.id}
                token={token}
                application={application}
                onWithdraw={(item, trigger) => setWithdrawal({ application: item, trigger })}
              />
            ))}
          </ul>
        )}
      </CardContent>
      {withdrawal && (
        <ActionConfirmationDialog
          title={`Withdraw your application for "${withdrawal.application.job_title}"?`}
          description="This will remove the application from My Applications."
          actionLabel="Withdraw"
          pendingLabel="Withdrawing…"
          variant="destructive"
          onConfirm={() => handleWithdraw(withdrawal.application)}
          onDismiss={() => setWithdrawal(null)}
          returnFocus={(confirmed) =>
            !confirmed && withdrawal.trigger.isConnected ? withdrawal.trigger : filterRef.current
          }
        />
      )}
    </Card>
  );
}

export default ApplicationsSection;
