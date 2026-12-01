const NAIVE_ISO_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/

export function parseBackendUtcDate(value) {
  if (!value) return null
  const normalized =
    typeof value === 'string' && NAIVE_ISO_RE.test(value.trim())
      ? `${value.trim().replace(' ', 'T')}Z`
      : value
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function toDateTimeLocalInput(value) {
  const date = parseBackendUtcDate(value)
  if (!date) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromDateTimeLocalInput(value) {
  if (!value || !value.trim()) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toISOString()
}

export function validateFutureDeadline(isoString) {
  if (!isoString) return null
  const date = parseBackendUtcDate(isoString)
  if (!date) return 'Please enter a valid application deadline.'
  if (date.getTime() <= Date.now()) {
    return 'Application deadline must be in the future.'
  }
  return null
}

export function formatDeadline(value) {
  const date = parseBackendUtcDate(value)
  if (!date) return null
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function isDeadlineApproaching(value, hours = 48) {
  const date = parseBackendUtcDate(value)
  if (!date) return false
  const diffMs = date.getTime() - Date.now()
  return diffMs > 0 && diffMs <= hours * 60 * 60 * 1000
}
