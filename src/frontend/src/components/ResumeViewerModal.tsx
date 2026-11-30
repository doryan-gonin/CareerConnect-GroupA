import { ExternalLink, FileText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Spinner } from "./ui/spinner";

type ResumeViewerModalProps = {
  isOpen: boolean;
  onClose: () => void;
  pdfBlob?: Blob | null;
  applicantName?: string;
  resumeName?: string;
  isLoading?: boolean;
  error?: string;
};

export default function ResumeViewerModal({
  isOpen,
  onClose,
  pdfBlob,
  applicantName,
  resumeName,
  isLoading,
  error,
}: ResumeViewerModalProps) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    if (!isOpen || !pdfBlob) return;
    const url = URL.createObjectURL(pdfBlob);
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setPreview({ blob: pdfBlob, url });
    });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [isOpen, pdfBlob]);

  const pdfUrl = isOpen && preview?.blob === pdfBlob ? preview?.url : undefined;
  const supportsInlinePreview = typeof navigator !== "undefined" && navigator.pdfViewerEnabled;
  const filename = !resumeName
    ? "resume.pdf"
    : resumeName.toLowerCase().endsWith(".pdf")
      ? resumeName
      : `${resumeName}.pdf`;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[min(88dvh,calc(100dvh-2rem))] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
        initialFocus={closeButton}
        showCloseButton={false}
      >
        <div className="shrink-0 border-b bg-muted p-3 sm:px-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2">
              <FileText aria-hidden="true" className="size-5 shrink-0 text-primary" />
              <div className="min-w-0">
                <DialogTitle className="truncate text-sm">
                  {applicantName ? `Resume — ${applicantName}` : "Resume Viewer"}
                </DialogTitle>
                {resumeName && (
                  <p className="truncate text-xs text-muted-foreground" title={resumeName}>
                    {resumeName}
                  </p>
                )}
                <DialogDescription className="sr-only">
                  Preview and download the selected resume.
                </DialogDescription>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {pdfUrl && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9"
                    nativeButton={false}
                    role="link"
                    render={<a href={pdfUrl} download={filename} aria-label="Download PDF" />}
                  >
                    Download
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9"
                    nativeButton={false}
                    role="link"
                    render={
                      <a
                        href={pdfUrl}
                        target="_blank"
                        rel="noopener"
                        aria-label="Open in new tab"
                      />
                    }
                  >
                    New tab <ExternalLink aria-hidden="true" />
                  </Button>
                </>
              )}
              <DialogClose
                ref={closeButton}
                aria-label="Close modal"
                render={<Button variant="ghost" size="icon-lg" className="ml-auto" />}
              >
                <X aria-hidden="true" />
              </DialogClose>
            </div>
          </div>
          {pdfUrl && supportsInlinePreview && (
            <p className="mt-2 text-xs text-muted-foreground">
              If the preview is blank or incomplete, open it in a new tab or download the PDF.
            </p>
          )}
        </div>

        <div className="relative flex min-h-0 flex-1 overflow-auto bg-muted">
          {(isLoading || (pdfBlob && !pdfUrl)) && (
            <div
              role="status"
              className="m-auto flex items-center gap-2 p-4 text-sm text-muted-foreground"
            >
              <Spinner aria-hidden="true" role="presentation" />
              Loading resume…
            </div>
          )}
          {error && !isLoading && (
            <div className="m-auto w-full max-w-md p-4">
              <Alert variant="destructive">
                <AlertDescription className="wrap-anywhere">
                  <span className="font-semibold">Could not load resume</span>
                  <br />
                  {error}
                </AlertDescription>
                <DialogClose render={<Button variant="outline" className="mt-2 w-fit" />}>
                  Close
                </DialogClose>
              </Alert>
            </div>
          )}
          {pdfUrl &&
            !error &&
            (supportsInlinePreview ? (
              <iframe
                src={pdfUrl}
                title={applicantName ? `Resume of ${applicantName}` : "Resume PDF"}
                className="absolute inset-0 block h-full w-full border-0 bg-card"
              />
            ) : (
              <p className="m-auto max-w-sm p-4 text-center text-sm text-muted-foreground">
                This browser does not support inline PDF preview. Open the resume in a new tab or
                download it above.
              </p>
            ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
