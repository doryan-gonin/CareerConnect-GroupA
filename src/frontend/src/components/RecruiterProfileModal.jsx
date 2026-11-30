import { useEffect, useState } from 'react'
import { getRecruiterProfile } from '../api/profiles'
import MarkdownView from './MarkdownView'

const LINK_LABELS = {
  github: 'GitHub',
  linkedin: 'LinkedIn',
  personal_website: 'Website',
}

export default function RecruiterProfileModal({
  isOpen,
  onClose,
  token,
  recruiterId,
}) {
  const [profile, setProfile] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen || !recruiterId || !token) return
    let cancelled = false

    async function load() {
      setIsLoading(true)
      setError('')
      setProfile(null)
      try {
        const data = await getRecruiterProfile(token, recruiterId)
        if (!cancelled) {
          setProfile(data)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to load recruiter profile.')
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [isOpen, recruiterId, token])

  useEffect(() => {
    if (!isOpen) return
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const fullName = profile
    ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || 'Recruiter'
    : 'Recruiter Profile'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="recruiter-profile-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50 px-5 py-3.5">
          <div className="min-w-0">
            <h3 id="recruiter-profile-modal-title" className="truncate text-base font-semibold text-gray-900">
              {fullName}
            </h3>
            {profile && (profile.job_title || profile.company_name) && (
              <p className="truncate text-xs text-gray-600">
                {[profile.job_title, profile.company_name].filter(Boolean).join(' at ')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1.5 text-gray-400 transition hover:bg-gray-200 hover:text-gray-700"
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-sm">
          {isLoading ? (
            <div className="py-10 text-center text-gray-500">Loading recruiter profile…</div>
          ) : error ? (
            <p className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p>
          ) : profile ? (
            <div className="space-y-5">
              <dl className="grid grid-cols-1 gap-3 rounded-lg bg-gray-50 p-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-gray-500">Company</dt>
                  <dd className="font-medium text-gray-900">
                    {profile.company_name || <span className="italic text-gray-400">Not provided</span>}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-500">Role / Title</dt>
                  <dd className="font-medium text-gray-900">
                    {profile.job_title || <span className="italic text-gray-400">Not provided</span>}
                  </dd>
                </div>
                {profile.location && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-gray-500">Location</dt>
                    <dd className="font-medium text-gray-900">{profile.location}</dd>
                  </div>
                )}
              </dl>

              {profile.bio && (
                <div>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500">
                    About
                  </h4>
                  <div className="rounded-lg border border-gray-100 bg-gray-50/50 p-3 text-gray-700">
                    <MarkdownView content={profile.bio} />
                  </div>
                </div>
              )}

              {profile.links?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
                    Links
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {profile.links.map((link) => (
                      <a
                        key={link.id}
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-purple-200 bg-purple-50 px-3 py-1 text-xs font-medium text-purple-700 hover:bg-purple-100"
                      >
                        {LINK_LABELS[link.link_type] || link.link_type} ↗
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {profile.experience?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
                    Experience
                  </h4>
                  <ul className="space-y-2">
                    {profile.experience.map((exp) => (
                      <li key={exp.id} className="rounded-md bg-gray-50 p-3">
                        <p className="font-medium text-gray-900">
                          {exp.job_title} at {exp.company_name}
                        </p>
                        <p className="text-xs text-gray-500">
                          {exp.start_date || '?'} – {exp.end_date || 'Present'}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
