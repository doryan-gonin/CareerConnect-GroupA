import { isApplicationStatus, type ApplicationStatus } from "../api/types";

const STATUS_STYLES: Record<ApplicationStatus, string> = {
  Applied: "bg-info-surface text-info",
  "Under Review": "bg-warning-surface text-warning",
  Interview: "bg-interview-surface text-interview",
  Offered: "bg-success-surface text-success",
  Rejected: "bg-destructive-surface text-destructive",
};

interface ApplicationStatusBadgeProps {
  status: ApplicationStatus | string;
}

function ApplicationStatusBadge({ status }: ApplicationStatusBadgeProps) {
  const styles = isApplicationStatus(status)
    ? STATUS_STYLES[status]
    : "bg-muted text-muted-foreground";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${styles}`}
    >
      {status}
    </span>
  );
}

export default ApplicationStatusBadge;
