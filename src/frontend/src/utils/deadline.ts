const LOCAL_MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const LEGACY_UTC = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;
const CLOSING_SOON_MS = 48 * 60 * 60 * 1000;
const deadlineFormat = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

export function parseDeadline(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(LEGACY_UTC.test(value) ? `${value.replace(" ", "T")}Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function localMinute(date: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function deadlineInputValue(value?: string | null): string {
  const date = parseDeadline(value);
  return date ? localMinute(date) : "";
}

export function readDeadlineInput(value: string, now = Date.now()): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!LOCAL_MINUTE.test(value) || Number.isNaN(date.getTime()) || localMinute(date) !== value) {
    // Date normalizes invalid dates and nonexistent local times at DST jumps.
    throw new Error("Enter a valid date and time in your time zone.");
  }
  if (date.getTime() <= now) throw new Error("Application deadline must be in the future.");
  return date.toISOString();
}

export function deadlineDisplay(value?: string | null, now = Date.now()) {
  const date = parseDeadline(value);
  if (!date) return null;
  const remaining = date.getTime() - now;
  return {
    dateTime: date.toISOString(),
    label: deadlineFormat.format(date),
    closingSoon: remaining > 0 && remaining <= CLOSING_SOON_MS,
    expired: remaining <= 0,
  };
}
