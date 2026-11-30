import { useRef, useState } from "react";
import { Alert, AlertDescription } from "./ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Spinner } from "./ui/spinner";

type Props = {
  title: string;
  description: string;
  actionLabel: string;
  pendingLabel: string;
  variant: "default" | "destructive";
  onConfirm: () => Promise<void>;
  onDismiss: () => void;
  returnFocus: (confirmed: boolean) => HTMLElement | null;
};

export default function ActionConfirmationDialog({
  title,
  description,
  actionLabel,
  pendingLabel,
  variant,
  onConfirm,
  onDismiss,
  returnFocus,
}: Props) {
  const [open, setOpen] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const confirmed = useRef(false);

  async function confirm() {
    if (!open || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      await onConfirm();
      confirmed.current = true;
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen, details) => {
        if (inFlight.current) {
          details.cancel();
          return;
        }
        setOpen(nextOpen);
      }}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) onDismiss();
      }}
    >
      <AlertDialogContent
        initialFocus={cancelRef}
        finalFocus={() => returnFocus(confirmed.current)}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto wrap-anywhere"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <span className="sr-only" role="status">
          {pending ? pendingLabel : ""}
        </span>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef} disabled={pending}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            type="button"
            variant={variant}
            disabled={pending}
            focusableWhenDisabled
            className="aria-disabled:opacity-60"
            onClick={confirm}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden="true" />}
            {pending ? pendingLabel : actionLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
