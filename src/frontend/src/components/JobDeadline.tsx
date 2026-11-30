import { cn } from "cn";
import { deadlineDisplay } from "../utils/deadline";
import { Badge } from "./ui/badge";

export default function JobDeadline({
  value,
  active = true,
  className,
}: {
  value?: string | null;
  active?: boolean;
  className?: string;
}) {
  const deadline = deadlineDisplay(value);
  if (!deadline) return null;
  return (
    <p
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground",
        className,
      )}
    >
      <span className="min-w-0 wrap-anywhere">
        Application deadline: <time dateTime={deadline.dateTime}>{deadline.label}</time>
      </span>
      {active && deadline.closingSoon && <Badge variant="outline">Closing soon</Badge>}
    </p>
  );
}
