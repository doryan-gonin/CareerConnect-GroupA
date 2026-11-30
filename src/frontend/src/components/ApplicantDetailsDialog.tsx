import type { RecruiterApplication } from "../api/types";
import SubmittedProfileDetails from "./SubmittedProfileDetails";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";

export default function ApplicantDetailsDialog({
  application,
}: {
  application: RecruiterApplication;
}) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" className="text-xs" />}>
        View Details
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="wrap-anywhere">{application.applicant_name}</DialogTitle>
          <DialogDescription>Profile details submitted with this application.</DialogDescription>
        </DialogHeader>
        <SubmittedProfileDetails details={application} />
      </DialogContent>
    </Dialog>
  );
}
