import { useCallback, useState } from "react";
import { getRecruiterProfile } from "../api/profiles";
import { useAsyncResource } from "../hooks/useAsyncResource";
import SubmittedProfileDetails from "./SubmittedProfileDetails";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import { Skeleton } from "./ui/skeleton";

function RecruiterProfileBody({ token, recruiterId }: { token: string; recruiterId: number }) {
  const load = useCallback(
    (signal: AbortSignal) => getRecruiterProfile(token, recruiterId, signal),
    [token, recruiterId],
  );
  const { data: profile, isLoading, error, reload } = useAsyncResource(load, [load]);

  if (isLoading)
    return (
      <div role="status" aria-label="Loading recruiter profile">
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (error)
    return (
      <Alert variant="destructive">
        <AlertDescription>{error.message}</AlertDescription>
        <Button type="button" variant="outline" onClick={reload}>
          Try again
        </Button>
      </Alert>
    );
  if (!profile) return null;
  return (
    <div className="space-y-4 wrap-anywhere">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">{profile.display_name}</h3>
        {(profile.job_title || profile.company_name) && (
          <p>{[profile.job_title, profile.company_name].filter(Boolean).join(" · ")}</p>
        )}
        {profile.location && <p className="text-muted-foreground">{profile.location}</p>}
      </div>
      {profile.bio && <p className="whitespace-pre-wrap">{profile.bio}</p>}
      <SubmittedProfileDetails details={profile} recruiter />
    </div>
  );
}

export default function RecruiterProfileDialog({
  token,
  recruiterId,
  label,
}: {
  token: string;
  recruiterId: number;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant="link"
            size="sm"
            className="h-auto min-w-0 whitespace-normal px-0 text-left text-xs wrap-anywhere"
          />
        }
      >
        {label}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="pr-8">
          <DialogTitle>Recruiter Profile</DialogTitle>
          <DialogDescription>Details the recruiter shares with signed-in users.</DialogDescription>
        </DialogHeader>
        {open && <RecruiterProfileBody token={token} recruiterId={recruiterId} />}
      </DialogContent>
    </Dialog>
  );
}
