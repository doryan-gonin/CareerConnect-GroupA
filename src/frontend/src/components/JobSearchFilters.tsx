import { useState, type FormEvent } from "react";
import { RefreshCw, Search, Sparkles } from "lucide-react";
import type { JobSearchOptions } from "../api/jobs";
import { JOB_SCHEDULES, JOB_TYPES, PRESET_CATEGORIES } from "../constants/jobs";
import LocationAutocomplete from "./LocationAutocomplete";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

const CATEGORIES = ["All categories", ...PRESET_CATEGORIES, "Other"];
const TYPES = ["All types", ...JOB_TYPES];
const SCHEDULES = ["All schedules", ...JOB_SCHEDULES];
const SORTS = {
  "Newest first": { sortBy: "posted_at", sortOrder: "desc" },
  "Oldest first": { sortBy: "posted_at", sortOrder: "asc" },
  "Soonest deadline": { sortBy: "deadline", sortOrder: "asc" },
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
        <SelectTrigger aria-label={label} className="w-full min-w-0 data-[size=default]:h-11">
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
  isRecruiter: boolean;
  onSearch: (options: JobSearchOptions) => void;
  onRegenerateSuggestions: () => void;
  isRegeneratingSuggestions: boolean;
  isLoadingJobs: boolean;
  onReset: () => void;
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

function JobSearchFilters({
  isRecruiter,
  onSearch,
  onRegenerateSuggestions,
  isRegeneratingSuggestions,
  isLoadingJobs,
  onReset,
}: Props) {
  const [filters, setFilters] = useState(defaults);
  const sortOptions = Object.keys(SORTS).filter((sort) => !isRecruiter || sort !== "Best AI match");

  function search(next: typeof defaults) {
    setFilters(next);
    onSearch({
      keyword: next.keyword.trim(),
      location: next.location.trim(),
      category: next.category === defaults.category ? undefined : next.category,
      jobType: next.jobType === defaults.jobType ? undefined : next.jobType,
      jobSchedule: next.jobSchedule === defaults.jobSchedule ? undefined : next.jobSchedule,
      ...SORTS[next.sort],
      aiSuggested: !isRecruiter && (next.aiSuggested || next.sort === "Best AI match"),
      page: 1,
    });
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(filters);
  }

  const suggestionsOn = filters.aiSuggested || filters.sort === "Best AI match";

  return (
    <div>
      <h1 className="text-2xl font-semibold">Browse jobs</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Find postings by role, company, or location.
      </p>
      <form
        onSubmit={handleSearch}
        aria-label="Search job postings"
        className="mt-4 grid gap-3 rounded-xl border bg-card p-4"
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
              className="h-11 text-base sm:text-sm"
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
              className="min-w-0 [&_input]:h-11 [&_input]:text-base sm:[&_input]:text-sm"
            />
          </div>
          <Button type="submit" className="h-11 px-5">
            <Search aria-hidden="true" /> Search
          </Button>
        </div>
        <div className="grid gap-x-3 gap-y-2 border-t pt-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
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
                  search({
                    ...filters,
                    aiSuggested: !suggestionsOn,
                    sort: filters.sort === "Best AI match" ? defaults.sort : filters.sort,
                  })
                }
                className="h-11 px-3"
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
              className="h-11 px-3"
            >
              Reset
            </Button>
          </div>
          {!isRecruiter && suggestionsOn && (
            <Button
              type="button"
              variant="outline"
              className="h-11 justify-self-start px-3 md:col-start-2"
              disabled={isLoadingJobs || isRegeneratingSuggestions}
              focusableWhenDisabled
              onClick={onRegenerateSuggestions}
            >
              <RefreshCw
                aria-hidden="true"
                className={isRegeneratingSuggestions ? "motion-safe:animate-spin" : undefined}
              />
              Regenerate suggestions
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

export default JobSearchFilters;
