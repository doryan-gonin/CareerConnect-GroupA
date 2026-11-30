import { useEffect } from 'react'
import ApplicationStatusBadge from './ApplicationStatusBadge'
import MarkdownView from './MarkdownView'

const LINK_LABELS = {
  github: 'GitHub',
  linkedin: 'LinkedIn',
  personal_website: 'Personal Website',
}

export default function ApplicantDetailModal({
  isOpen,
  onClose,
  application,
  onOpenResume,
  onUpdateStatus,
  isUpdatingStatus = false,
}) {
  useEffect(() => {
    if (!isOpen) return
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen || !application) return null

  const links = application.links || []
  const languages = application.languages || []
  const experience = application.experience || []
  const education = application.education || []

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="applicant-detail-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 bg-gray-50 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="applicant-detail-modal-title"
                className="truncate text-base font-semibold text-gray-900"
              >
                {application.applicant_name || `Applicant #${application.applicant_id}`}
              </h3>
              <ApplicationStatusBadge status={application.status} />
            </div>
            {application.applicant_email && (
              <a
                href={`mailto:${application.applicant_email}`}
                className="mt-0.5 inline-block text-xs text-purple-600 hover:underline"
              >
                {application.applicant_email}
              </a>
            )}
            <p className="mt-1 text-xs text-gray-500">
              Applied on {new Date(application.applied_at).toLocaleString()}
              {application.updated_at && (
                <>
                  {' '}· Updated on {new Date(application.updated_at).toLocaleDateString()}
                  {application.updated_by_name ? ` by ${application.updated_by_name}` : ''}
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close applicant details"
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

        {/* Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-white px-5 py-3 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor={`modal-status-${application.id}`} className="font-medium text-gray-600">
              Status:
            </label>
            <select
              id={`modal-status-${application.id}`}
              value={application.status}
              onChange={(e) => onUpdateStatus(e.target.value)}
              disabled={isUpdatingStatus}
              className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-800 outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 disabled:opacity-50"
            >
              <option value="Applied">Applied</option>
              <option value="Under Review">Under Review</option>
              <option value="Interview">Interview</option>
              <option value="Offered">Offered</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          {application.resume_id != null && (
            <button
              type="button"
              onClick={onOpenResume}
              className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 hover:text-purple-600"
            >
              View Resume{application.resume_name ? ` (${application.resume_name})` : ''}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {/* Professional Links */}
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Professional Links
            </h4>
            {links.length === 0 ? (
              <p className="text-xs italic text-gray-400">No links provided.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {links.map((link, idx) => (
                  <a
                    key={`${link.link_type}-${idx}`}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-purple-200 bg-purple-50 px-3 py-1 text-xs font-medium text-purple-700 hover:bg-purple-100"
                  >
                    {LINK_LABELS[link.link_type] || link.link_type}: {link.url} ↗
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Languages */}
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Languages
            </h4>
            {languages.length === 0 ? (
              <p className="text-xs italic text-gray-400">No languages provided.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {languages.map((lang, idx) => (
                  <span
                    key={`${lang.language}-${idx}`}
                    className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700"
                  >
                    {lang.language}
                    {lang.fluency_level ? ` — ${lang.fluency_level}` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Work Experience */}
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Work Experience
            </h4>
            {experience.length === 0 ? (
              <p className="text-xs italic text-gray-400">No work experience provided.</p>
            ) : (
              <ul className="space-y-2.5">
                {experience.map((exp, idx) => (
                  <li key={idx} className="rounded-lg border border-gray-200 bg-gray-50/70 p-3">
                    <p className="font-medium text-gray-900">
                      {exp.job_title} at {exp.company_name}
                    </p>
                    {(exp.start_date || exp.end_date) && (
                      <p className="text-xs text-gray-500">
                        {exp.start_date || '?'} – {exp.end_date || 'Present'}
                      </p>
                    )}
                    {exp.description && (
                      <div className="mt-2 border-t border-gray-200/70 pt-2 text-xs text-gray-700">
                        <MarkdownView content={exp.description} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Education */}
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Education & Diplomas
            </h4>
            {education.length === 0 ? (
              <p className="text-xs italic text-gray-400">No education entries provided.</p>
            ) : (
              <ul className="space-y-2.5">
                {education.map((edu, idx) => (
                  <li key={idx} className="rounded-lg border border-gray-200 bg-gray-50/70 p-3">
                    <p className="font-medium text-gray-900">
                      {edu.degree}
                      {edu.field_of_study ? ` in ${edu.field_of_study}` : ''}
                    </p>
                    <p className="text-xs text-gray-600">
                      {edu.institution}
                      {(edu.start_date || edu.end_date)
                        ? ` (${edu.start_date || '?'} – ${edu.end_date || 'Present'})`
                        : ''}
                    </p>
                    {edu.description && (
                      <p className="mt-1.5 text-xs text-gray-700">{edu.description}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Cover Letter */}
          {application.cover_letter && (
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
                Cover Letter
              </h4>
              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3 text-xs whitespace-pre-wrap text-gray-700">
                {application.cover_letter}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
