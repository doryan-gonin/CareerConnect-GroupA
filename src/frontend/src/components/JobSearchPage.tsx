import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ExternalLink, FileSearch, SearchX } from "lucide-react";
import { cn } from "cn";
import {
  recordJobView,
  regenerateJobSuggestions,
  saveJob,
  searchJobs,
  unsaveJob,
  type JobSearchOptions,
} from "../api/jobs";
import type { Job } from "../api/types";
import { useAsyncResource } from "../hooks/useAsyncResource";
import { useCandidateJobMetadata } from "../hooks/useCandidateJobMetadata";
import JobListCard from "./JobListCard";
import JobSearchFilters from "./JobSearchFilters";
import JobSearchPreview from "./JobSearchPreview";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty";
import { Skeleton } from "./ui/skeleton";

type Props = {
  token: string;
  onViewJob?: (jobId: number) => void;
  onApplyJob?: (jobId: number) => void;
  isRecruiter?: boolean;
};

function JobSearchPage({ token, onViewJob, onApplyJob, isRecruiter = false }: Props) {
  const [search, setSearch] = useState<JobSearchOptions>({});
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [pendingSaveIds, setPendingSaveIds] = useState(() => new Set<number>());
  const [savedOverrides, setSavedOverrides] = useState<Record<number, boolean>>({});
  const [saveError, setSaveError] = useState("");
  const [isRegeneratingSuggestions, setIsRegeneratingSuggestions] = useState(false);
  const [regenerateError, setRegenerateError] = useState("");
  const loadJobs = useCallback(
    async (signal: AbortSignal) => {
      try {
        return { token, search, jobs: await searchJobs(token, search, signal), error: null };
      } catch (cause) {
        if (signal.aborted) throw cause;
        return {
          token,
          search,
          jobs: null,
          error: cause instanceof Error ? cause : new Error(String(cause)),
        };
      }
    },
    [token, search],
  );
  const aiSuggestionsActive = !isRecruiter && search.aiSuggested;
  const showRegenerating = aiSuggestionsActive && isRegeneratingSuggestions;
  const { data: outcome } = useAsyncResource(loadJobs, []);
  const { data: metadata, isLoading: isLoadingMetadata } = useCandidateJobMetadata(
    token,
    Boolean(token) && !isRecruiter,
  );
  // Bind cards to their request. On first load, wait for the candidate badges
  // too so a second wave of badge rows can't move already visible results.
  const current = outcome?.token === token && outcome.search === search ? outcome : null;
  const isLoading = !current || (Boolean(current.jobs?.jobs.length) && isLoadingMetadata);
  const data = isLoading ? null : current?.jobs;
  const error = current?.error;
  const hasAttemptedSearch = outcome?.token === token;
  const statusByJobId = metadata?.statusByJobId ?? {};
  const savedByJobId = { ...metadata?.savedByJobId, ...savedOverrides };
  const selectedJob = data?.jobs.find((job) => job.id === selectedJobId);
  const selectedStatus = selectedJob ? statusByJobId[selectedJob.id] : undefined;
  const resultTrigger = useRef<HTMLButtonElement | null>(null);
  const previewHeading = useRef<HTMLHeadingElement | null>(null);
  const previewPanel = useRef<HTMLDivElement | null>(null);
  const resultsHeading = useRef<HTMLHeadingElement | null>(null);
  const focusPreview = useRef(false);
  const focusResults = useRef(false);
  const hasResults = Boolean(data && data.total > 0);
  const total = data?.total ?? 0;
  const showPreview = isLoading || hasResults;
  const resultsStatus = showRegenerating
    ? "Regenerating suggestions…"
    : isLoading
      ? hasAttemptedSearch && !current
        ? "Updating jobs…"
        : "Loading jobs…"
      : error
        ? ""
        : `${total.toLocaleString()} ${total === 1 ? "job" : "jobs"} found`;

  useEffect(() => {
    if (selectedJobId !== null && focusPreview.current) {
      focusPreview.current = false;
      previewHeading.current?.focus({ preventScroll: true });
      previewPanel.current?.scrollIntoView({ block: "start" });
    } else if (selectedJobId === null && focusResults.current) {
      focusResults.current = false;
      const target = resultTrigger.current?.isConnected
        ? resultTrigger.current
        : resultsHeading.current;
      target?.focus();
    }
  }, [selectedJobId]);

  async function handleToggleSaved(jobId: number) {
    if (isRecruiter || pendingSaveIds.has(jobId)) return;
    const wasSaved = Boolean(savedByJobId[jobId]);
    const previousOverride = savedOverrides[jobId];
    setSaveError("");
    setPendingSaveIds((current) => new Set(current).add(jobId));
    setSavedOverrides((current) => ({ ...current, [jobId]: !wasSaved }));
    try {
      if (wasSaved) await unsaveJob(token, jobId);
      else await saveJob(token, jobId);
    } catch (caught) {
      setSavedOverrides((current) => {
        const next = { ...current };
        if (previousOverride === undefined) delete next[jobId];
        else next[jobId] = previousOverride;
        return next;
      });
      setSaveError(caught instanceof Error ? caught.message : "Failed to update saved job.");
    } finally {
      setPendingSaveIds((current) => {
        const next = new Set(current);
        next.delete(jobId);
        return next;
      });
    }
  }

  function handleSelectJob(job: Job, trigger: HTMLButtonElement) {
    resultTrigger.current = trigger;
    focusPreview.current = !window.matchMedia("(min-width: 64rem)").matches;
    if (job.id === selectedJobId && focusPreview.current) {
      focusPreview.current = false;
      previewHeading.current?.focus();
    }
    setSelectedJobId(job.id);
    recordJobView(token, job.id).catch(() => {});
  }

  function handleSearch(options: JobSearchOptions) {
    setSearch(options);
    setSelectedJobId(null);
    setSaveError("");
    setRegenerateError("");
  }

  async function handleRegenerateSuggestions() {
    if (isRecruiter || !search.aiSuggested || isLoading || isRegeneratingSuggestions) return;
    setIsRegeneratingSuggestions(true);
    setRegenerateError("");
    try {
      await regenerateJobSuggestions(token);
      // Preserve the applied filters, including changes made while the request was in flight.
      setSearch((current) => (current.aiSuggested ? { ...current, page: 1 } : current));
    } catch (cause) {
      setRegenerateError(
        cause instanceof Error ? cause.message : "Failed to regenerate suggestions.",
      );
    } finally {
      setIsRegeneratingSuggestions(false);
    }
  }

  function handleRetry() {
    resultsHeading.current?.focus();
    setSearch({ ...search });
  }

  function handleBackToResults() {
    focusResults.current = true;
    setSelectedJobId(null);
  }

  function changePage(page: number) {
    resultsHeading.current?.focus();
    handleSearch({ ...search, page });
  }

  return (
    <div className="flex flex-col gap-6">
      <JobSearchFilters
        onSearch={handleSearch}
        onReset={() => handleSearch({})}
        isRecruiter={isRecruiter}
      />
      <div id="job-results" tabIndex={-1} className="focus-visible:focus-ring">
        <p role="status" className="sr-only">
          {resultsStatus}
        </p>
        {aiSuggestionsActive && regenerateError && (
          <Alert variant="destructive" className="mb-3 max-w-xl">
            <AlertTitle>Couldn’t regenerate suggestions</AlertTitle>
            <AlertDescription>{regenerateError}</AlertDescription>
          </Alert>
        )}
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section
            aria-labelledby="job-results-heading"
            aria-busy={isLoading}
            className={cn(
              "min-w-0",
              !showPreview && "lg:col-span-2",
              selectedJob && "hidden lg:block",
            )}
          >
            <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="flex flex-wrap items-center gap-x-2">
                <h2
                  id="job-results-heading"
                  ref={resultsHeading}
                  tabIndex={-1}
                  className="rounded-sm text-lg font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  Job results
                </h2>
                {aiSuggestionsActive && (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger
                      render={
                        <Button variant="ghost" size="xs" className="h-8 text-muted-foreground" />
                      }
                    >
                      AI suggestions <ChevronDown aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="w-max min-w-48">
                      <DropdownMenuItem
                        className="min-h-9"
                        disabled={isLoading || isRegeneratingSuggestions}
                        onClick={() => void handleRegenerateSuggestions()}
                      >
                        Regenerate suggestions
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {showRegenerating || isLoading || !error ? (
                <p aria-hidden="true" className="text-sm tabular-nums text-muted-foreground">
                  {isLoading || showRegenerating
                    ? resultsStatus
                    : `${total.toLocaleString()} ${total === 1 ? "job" : "jobs"}`}
                </p>
              ) : null}
            </div>
            {saveError && !selectedJob && (
              <Alert variant="destructive" className="mb-3" role="alert">
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            )}
            {error && !isLoading ? (
              <Alert variant="destructive" className="max-w-xl bg-background">
                <AlertTitle>Couldn’t load job postings</AlertTitle>
                <AlertDescription>
                  <p>{error.message} Try again without re-entering your search.</p>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 min-h-11"
                    onClick={handleRetry}
                  >
                    Try again
                  </Button>
                </AlertDescription>
              </Alert>
            ) : isLoading ? (
              <div className="grid gap-2.5" aria-label="Loading jobs">
                {[1, 2, 3].map((index) => (
                  <div
                    key={index}
                    className={cn(
                      "relative grid gap-2 rounded-xl border bg-card px-4 py-3.5",
                      !isRecruiter && "pr-16",
                    )}
                    aria-hidden="true"
                  >
                    <div>
                      <div className="flex h-[1.375rem] flex-col justify-center gap-1 max-[359px]:h-11">
                        <Skeleton className="h-4 w-3/4 motion-reduce:animate-none" />
                        <Skeleton className="hidden h-4 w-1/2 motion-reduce:animate-none max-[359px]:block" />
                      </div>
                      <div className="mt-0.5 flex h-5 items-center">
                        <Skeleton className="h-3.5 w-1/2 motion-reduce:animate-none" />
                      </div>
                    </div>
                    <div className="flex h-4 flex-col justify-center gap-1 max-[359px]:h-9">
                      <Skeleton className="h-3 w-2/3 motion-reduce:animate-none" />
                      <Skeleton className="hidden h-3 w-1/3 motion-reduce:animate-none max-[359px]:block" />
                    </div>
                    {!isRecruiter && (
                      <Skeleton className="absolute top-3 right-3 size-11 motion-reduce:animate-none" />
                    )}
                  </div>
                ))}
              </div>
            ) : hasResults && data ? (
              <>
                <ul className="grid gap-2.5">
                  {data.jobs.map((job) => (
                    <JobListCard
                      key={job.id}
                      job={job}
                      isSelected={selectedJob?.id === job.id}
                      isRecruiter={isRecruiter}
                      isSaved={Boolean(savedByJobId[job.id])}
                      isPending={pendingSaveIds.has(job.id)}
                      applicationStatus={statusByJobId[job.id]}
                      onSelect={handleSelectJob}
                      onToggleSaved={() => void handleToggleSaved(job.id)}
                    />
                  ))}
                </ul>
                <div className="mt-4 grid gap-2 border-t pt-3">
                  <p className="text-center text-sm tabular-nums text-muted-foreground">
                    Showing {((data.page - 1) * data.limit + 1).toLocaleString()}–
                    {Math.min(data.page * data.limit, total).toLocaleString()} of{" "}
                    {total.toLocaleString()} {total === 1 ? "job" : "jobs"}
                  </p>
                  {data.total_pages > 1 && (
                    <nav
                      aria-label="Job result pages"
                      className="flex flex-wrap items-center justify-center gap-1.5"
                    >
                      <Button
                        type="button"
                        variant="outline"
                        aria-disabled={data.page <= 1}
                        className="h-11"
                        onClick={() => {
                          if (data.page > 1) changePage(data.page - 1);
                        }}
                      >
                        Previous
                      </Button>
                      {visiblePages(data.page, data.total_pages).map((page, i) =>
                        page === null ? (
                          <span
                            key={`gap-${i}`}
                            aria-hidden="true"
                            className="px-1 text-xs text-muted-foreground"
                          >
                            …
                          </span>
                        ) : (
                          <Button
                            key={page}
                            type="button"
                            variant="outline"
                            aria-label={`Page ${page}`}
                            aria-current={data.page === page ? "page" : undefined}
                            className="size-11 p-0 tabular-nums aria-[current=page]:border-selection-border aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground"
                            onClick={() => {
                              if (page !== data.page) changePage(page);
                            }}
                          >
                            {page}
                          </Button>
                        ),
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        aria-disabled={data.page >= data.total_pages}
                        className="h-11"
                        onClick={() => {
                          if (data.page < data.total_pages) changePage(data.page + 1);
                        }}
                      >
                        Next
                      </Button>
                    </nav>
                  )}
                </div>
              </>
            ) : (
              !isLoading && (
                <Empty className="max-w-xl border bg-background">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <SearchX aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>No jobs found matching your search.</EmptyTitle>
                    <EmptyDescription>
                      Try a broader keyword or reset the filters to see all available postings.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )
            )}
          </section>
          {selectedJob ? (
            <div
              ref={previewPanel}
              className="min-w-0 scroll-mt-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:p-0.5"
            >
              <Button
                type="button"
                variant="ghost"
                className="mb-3 min-h-11 text-primary lg:hidden"
                onClick={handleBackToResults}
              >
                <ArrowLeft aria-hidden="true" /> Back to results
              </Button>
              <JobSearchPreview
                job={selectedJob}
                headingRef={previewHeading}
                isRecruiter={isRecruiter}
                isSaved={Boolean(savedByJobId[selectedJob.id])}
                isPending={pendingSaveIds.has(selectedJob.id)}
                applicationStatus={selectedStatus}
                saveError={saveError}
                onToggleSaved={() => void handleToggleSaved(selectedJob.id)}
                onViewJob={onViewJob}
                onApplyJob={onApplyJob}
              />
            </div>
          ) : (
            showPreview && (
              <div className="sticky top-4 hidden min-h-52 items-center justify-center rounded-xl border bg-background lg:flex">
                {isLoading ? (
                  <div aria-hidden="true" className="flex w-full flex-col items-center gap-3 p-6">
                    <Skeleton className="size-8 motion-reduce:animate-none" />
                    <Skeleton className="h-4 w-40 motion-reduce:animate-none" />
                    <Skeleton className="h-3 w-2/3 motion-reduce:animate-none" />
                  </div>
                ) : (
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <FileSearch aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>Select a posting to preview</EmptyTitle>
                      <EmptyDescription>
                        Compare roles without leaving your search. Use{" "}
                        <ExternalLink aria-hidden="true" className="inline size-3 align-[-0.1em]" />{" "}
                        Expand to open the full posting.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function visiblePages(page: number, total: number): (number | null)[] {
  const pages = Array.from({ length: total }, (_, i) => i + 1).filter(
    (number) => total <= 7 || number === 1 || number === total || Math.abs(number - page) <= 1,
  );
  return pages.flatMap((number, i) =>
    i > 0 && number - pages[i - 1] > 1 ? [null, number] : [number],
  );
}

export default JobSearchPage;
