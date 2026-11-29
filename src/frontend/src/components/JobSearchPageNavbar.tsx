import { useState, type FormEvent } from "react";
import { Search, Sparkles } from "lucide-react";
import type { JobSearchOptions } from "../api/jobs";
import type { Notification } from "../api/types";
import { JOB_SCHEDULES, JOB_TYPES, PRESET_CATEGORIES } from "../constants/jobs";
import LocationAutocomplete from "./LocationAutocomplete";
import NotificationBell from "./NotificationBell";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

const CATEGORIES = ["All categories", ...PRESET_CATEGORIES, "Other"];
const TYPES = ["All types", ...JOB_TYPES];
const SCHEDULES = ["All schedules", ...JOB_SCHEDULES];
const SORTS = {
  "Newest first": { sortBy: "posted_at", sortOrder: "desc" },
  "Oldest first": { sortBy: "posted_at", sortOrder: "asc" },
  "Highest salary": { sortBy: "salary_max", sortOrder: "desc" },
  "Lowest salary": { sortBy: "salary_min", sortOrder: "asc" },
  "Most hours": { sortBy: "max_hours_per_week", sortOrder: "desc" },
  "Fewest hours": { sortBy: "max_hours_per_week", sortOrder: "asc" },
  "Best AI match": { sortBy: "suggestion", sortOrder: "desc" },
} satisfies Record<string, Pick<JobSearchOptions, "sortBy" | "sortOrder">>;

type Sort = keyof typeof SORTS;

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <span className="text-xs font-medium" aria-hidden="true">
        {label}
      </span>
      <Select
        value={value}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
        modal={false}
      >
        <SelectTrigger
          aria-label={label}
          className="w-full min-w-0 border-border bg-background hover:border-purple-400 focus-visible:border-purple-700 focus-visible:ring-purple-700/35 data-[size=default]:h-11"
        >
          <SelectValue className="min-w-0" />
        </SelectTrigger>
        <SelectContent align="start" alignItemWithTrigger={false} className="min-w-56">
          {options.map((option) => (
            <SelectItem value={option} key={option} className="min-h-9">
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type Props = {
  token: string;
  onLogout: () => void;
  isLoggingOut: boolean;
  isRecruiter: boolean;
  onSearch: (options: JobSearchOptions) => void;
  onReset: () => void;
  onNavigateDashboard?: () => void;
  onNavigateSavedJobs?: () => void;
  onNotificationClick?: (notification: Notification) => void | Promise<void>;
};

const defaults = {
  keyword: "",
  location: "",
  category: CATEGORIES[0],
  jobType: TYPES[0],
  jobSchedule: SCHEDULES[0],
  sort: "Newest first" as Sort,
  aiSuggested: false,
};

function JobSearchPageNavbar({
  token,
  onLogout,
  isLoggingOut,
  isRecruiter,
  onSearch,
  onReset,
  onNavigateDashboard,
  onNavigateSavedJobs,
  onNotificationClick,
}: Props) {
  const [filters, setFilters] = useState(defaults);
  const sortOptions = Object.keys(SORTS).filter((sort) => !isRecruiter || sort !== "Best AI match");

  function search(next: typeof defaults, refreshSuggestions = false) {
    setFilters(next);
    onSearch({
      keyword: next.keyword.trim(),
      location: next.location.trim(),
      category: next.category === defaults.category ? undefined : next.category,
      jobType: next.jobType === defaults.jobType ? undefined : next.jobType,
      jobSchedule: next.jobSchedule === defaults.jobSchedule ? undefined : next.jobSchedule,
      ...SORTS[next.sort],
      aiSuggested: !isRecruiter && (next.aiSuggested || next.sort === "Best AI match"),
      refreshSuggestions,
      page: 1,
    });
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(filters);
  }

  const suggestionsOn = filters.aiSuggested || filters.sort === "Best AI match";
  const linkClasses = "min-h-9 px-1 sm:px-2.5 focus-visible:ring-purple-700/35";

  return (
    <header className="border-b bg-background">
      <a
        href="#job-results"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:ring-2 focus:ring-purple-700"
      >
        Skip to job results
      </a>
      <nav
        aria-label="Job search navigation"
        className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 sm:px-6"
      >
        <a
          href="/dashboard"
          onClick={(event) => {
            if (
              onNavigateDashboard &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              event.preventDefault();
              onNavigateDashboard();
            }
          }}
          className="rounded-sm py-1 text-xl font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-purple-700"
        >
          Career<span className="text-purple-700">Connect</span>
        </a>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-3">
          {onNavigateDashboard && (
            <Button
              variant="link"
              nativeButton={false}
              role="link"
              className={linkClasses}
              render={
                <a
                  href="/dashboard"
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigateDashboard();
                  }}
                />
              }
            >
              Dashboard
            </Button>
          )}
          {onNavigateSavedJobs && (
            <Button
              variant="link"
              nativeButton={false}
              role="link"
              className={linkClasses}
              render={
                <a
                  href="/saved"
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigateSavedJobs();
                  }}
                />
              }
            >
              Saved Jobs
            </Button>
          )}
          <NotificationBell token={token} onNotificationClick={onNotificationClick} />
          <Button
            variant="outline"
            size="sm"
            className="min-h-9 focus-visible:ring-purple-700/35"
            onClick={onLogout}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? "Logging out…" : "Log out"}
          </Button>
        </div>
      </nav>
      <div className="border-t bg-purple-50/55">
        <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-6">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Browse jobs</h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Find postings by role, company, or location.
          </p>
          <form
            onSubmit={handleSearch}
            aria-label="Search job postings"
            className="mt-4 grid gap-3"
          >
            <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_auto]">
              <div className="grid gap-1.5">
                <label htmlFor="job-keyword" className="text-sm font-medium">
                  Keyword
                </label>
                <Input
                  id="job-keyword"
                  name="keyword"
                  type="search"
                  autoComplete="off"
                  placeholder="Describe the job you want"
                  value={filters.keyword}
                  onChange={(event) => setFilters({ ...filters, keyword: event.target.value })}
                  className="h-11 bg-background text-base placeholder:text-muted-foreground focus-visible:border-purple-700 focus-visible:ring-purple-700/35 sm:text-sm"
                />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <label htmlFor="search-navbar-location" className="text-sm font-medium">
                  Location
                </label>
                <LocationAutocomplete
                  id="search-navbar-location"
                  name="location"
                  value={filters.location}
                  onChange={(location) => setFilters({ ...filters, location })}
                  onSelect={(location) => search({ ...filters, location })}
                  placeholder="City, province, or remote"
                  compact
                  className="min-w-0 [&_input]:h-11 [&_input]:text-base sm:[&_input]:text-sm [&_input]:placeholder:text-muted-foreground [&_input]:focus-visible:border-purple-700 [&_input]:focus-visible:ring-purple-700/35"
                />
              </div>
              <Button
                type="submit"
                className="h-11 bg-purple-700 px-5 text-white hover:bg-purple-800 focus-visible:ring-purple-700/35"
              >
                <Search aria-hidden="true" /> Search
              </Button>
            </div>
            <div className="grid gap-x-3 gap-y-2 border-t border-purple-950/10 pt-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div
                role="group"
                aria-label="Refine results"
                className="grid min-w-0 grid-cols-2 gap-2 min-[600px]:grid-cols-4"
              >
                <FilterSelect
                  label="Category"
                  value={filters.category}
                  options={CATEGORIES}
                  onChange={(category) => search({ ...filters, category })}
                />
                <FilterSelect
                  label="Job type"
                  value={filters.jobType}
                  options={TYPES}
                  onChange={(jobType) => search({ ...filters, jobType })}
                />
                <FilterSelect
                  label="Schedule"
                  value={filters.jobSchedule}
                  options={SCHEDULES}
                  onChange={(jobSchedule) => search({ ...filters, jobSchedule })}
                />
                <FilterSelect
                  label="Sort by"
                  value={filters.sort}
                  options={sortOptions}
                  onChange={(sort) => {
                    if (Object.hasOwn(SORTS, sort)) search({ ...filters, sort: sort as Sort });
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!isRecruiter && (
                  <Button
                    type="button"
                    variant="outline"
                    aria-pressed={suggestionsOn}
                    onClick={() =>
                      search(
                        {
                          ...filters,
                          aiSuggested: !suggestionsOn,
                          sort: filters.sort === "Best AI match" ? defaults.sort : filters.sort,
                        },
                        !suggestionsOn,
                      )
                    }
                    className="h-11 px-3 focus-visible:ring-purple-700/35 aria-pressed:border-purple-500 aria-pressed:bg-purple-100 aria-pressed:text-purple-900"
                  >
                    <Sparkles aria-hidden="true" /> AI suggested
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setFilters(defaults);
                    onReset();
                  }}
                  className="h-11 px-3 hover:bg-purple-100 focus-visible:ring-purple-700/35"
                >
                  Reset
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </header>
  );
}

export default JobSearchPageNavbar;
