import ApplicationStatusBadge from "./ApplicationStatusBadge";
import RecruiterProfileDialog from "./RecruiterProfileDialog";
import type { ApplicationDetail } from "../api/types";
import { Button } from "./ui/button";

type Props = {
  token: string;
  application: ApplicationDetail;
  onWithdraw: (application: ApplicationDetail, trigger: HTMLButtonElement) => void;
};

export default function ApplicationListItem({ token, application, onWithdraw }: Props) {
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{application.job_title}</span>
          <ApplicationStatusBadge status={application.status} />
        </div>
        <span className="text-xs text-muted-foreground">
          {application.company_name} · {application.location}
        </span>
        <span className="text-xs text-muted-foreground">
          Applied on {new Date(application.applied_at).toLocaleDateString()}
        </span>
        {application.updated_by_id != null && application.updated_by_name && (
          <div className="text-xs text-muted-foreground">
            <RecruiterProfileDialog
              token={token}
              recruiterId={application.updated_by_id}
              label={`Updated by ${application.updated_by_name}`}
            />
            {(application.updated_by_title || application.updated_by_company) && (
              <span className="wrap-anywhere">
                {" "}
                ·{" "}
                {[application.updated_by_title, application.updated_by_company]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </div>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={(event) => onWithdraw(application, event.currentTarget)}
        aria-haspopup="dialog"
        className="self-start text-xs text-destructive sm:self-center"
      >
        Withdraw
      </Button>
    </li>
  );
}
