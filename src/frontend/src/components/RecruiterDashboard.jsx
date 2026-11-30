
import { useEffect, useRef, useState } from 'react'
import {
  getMyJobs,
  closeJob,
  reopenJob,
  getJobApplicants,
  getApplicantResume,
  updateApplicantStatus,
} from '../api/jobs'
import { getProfile } from '../api/profiles'
import CreateJobForm from './CreateJobForm'
import EditJobForm from './EditJobForm'
import ApplicationStatusBadge from './ApplicationStatusBadge'
import ResumeViewerModal from './ResumeViewerModal'
import ApplicantDetailModal from './ApplicantDetailModal'
import ProfileSection from './ProfileSection'
import MarkdownView from './MarkdownView'
import { formatDeadline } from '../utils/deadline'

function sortRecruiterJobs(jobList, sortBy) {
  return [...jobList].sort((a, b) => {
    if (sortBy === 'recent_application') {
      const aTime = a.latest_application_at ? new Date(a.latest_application_at).getTime() : null
      const bTime = b.latest_application_at ? new Date(b.latest_application_at).getTime() : null
      if (aTime !== null && bTime !== null && aTime !== bTime) {
        return bTime - aTime
      }
      if (aTime !== null && bTime === null) return -1
      if (aTime === null && bTime !== null) return 1
    }
    const aPosted = new Date(a.posted_at).getTime()
    const bPosted = new Date(b.posted_at).getTime()
    if (aPosted !== bPosted) return bPosted - aPosted
    return (b.id || 0) - (a.id || 0)
  })
}

export default function RecruiterDashboard({ token }) {
  const [activeTab, setActiveTab] = useState('postings')
  const [recruiterCompany, setRecruiterCompany] = useState('')
  const [jobs, setJobs] = useState([])
  const [postingsSortBy, setPostingsSortBy] = useState('recent_application')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')

  const [showCreateForm, setShowCreateForm] = useState(false)
  const [editingJobId, setEditingJobId] = useState(null)

  const [selectedJobId, setSelectedJobId] = useState(null)
  const [applicants, setApplicants] = useState([])
  const [applicantsLoading, setApplicantsLoading] = useState(false)
  const [applicantsError, setApplicantsError] = useState('')
  const [detailApplication, setDetailApplication] = useState(null)

  // Applicant filtering & sorting state
  const [selectedStatuses, setSelectedStatuses] = useState([])
  const [languageFilter, setLanguageFilter] = useState('')
  const [applicantSortBy, setApplicantSortBy] = useState('applied_at')
  const [applicantSortOrder, setApplicantSortOrder] = useState('desc')
  const [statusCounts, setStatusCounts] = useState({})
  const [totalApplicantsCount, setTotalApplicantsCount] = useState(0)

  const [closingJobId, setClosingJobId] = useState(null)
  const applicantRequestId = useRef(0)
  const languageDebounceTimer = useRef(null)

  // Status feedback scoped per application: { [applicationId]: { type: 'success' | 'error', message: string } }
  const [statusFeedback, setStatusFeedback] = useState({})
  const feedbackTimers = useRef({})
  const [updatingApplicationId, setUpdatingApplicationId] = useState(null)

  // Inline expanded cover letter per application
  const [expandedCoverLetterId, setExpandedCoverLetterId] = useState(null)

  // Expanded job description preview per job
  const [expandedDescJobId, setExpandedDescJobId] = useState(null)

  // In-app resume viewer modal state
  const [resumeModal, setResumeModal] = useState({
    isOpen: false,
    applicantName: '',
    resumeName: '',
    blob: null,
    isLoading: false,
    error: '',
  })

  // Clean up feedback & debounce timers on unmount
  useEffect(() => {
    const timers = feedbackTimers.current
    return () => {
      Object.values(timers).forEach(clearTimeout)
      if (languageDebounceTimer.current) {
        clearTimeout(languageDebounceTimer.current)
      }
    }
  }, [])

  // Load the recruiter's jobs, including inactive jobs.
  useEffect(() => {
    let cancelled = false

    async function loadJobs() {
      setLoading(true)
      setError('')

      try {
        const data = await getMyJobs(token, postingsSortBy)

        if (!cancelled) {
          setJobs(data)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message)
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    loadJobs()

    return () => {
      cancelled = true
    }
  }, [token, postingsSortBy])

  useEffect(() => {
    let cancelled = false
    if (!token) return
    getProfile(token)
      .then((profile) => {
        if (!cancelled && profile?.company_name) {
          setRecruiterCompany(profile.company_name)
        }
      })
      .catch(() => {
        // Non-critical prefill lookup
      })
    return () => {
      cancelled = true
    }
  }, [token, activeTab])

  const activeJobs = jobs.filter(job => job.is_active)
  const closedJobs = jobs.filter(job => !job.is_active)

  // Add a newly published job to the dashboard.
  function handleJobCreated(newJob) {
    const normalizedJob = {
      application_count: 0,
      latest_application_at: null,
      ...newJob,
    }
    setJobs(previous => sortRecruiterJobs([normalizedJob, ...previous], postingsSortBy))
    setShowCreateForm(false)
    setActionError('')
  }

  // Replace an edited job with the updated backend record.
  function handleJobUpdated(updatedJob) {
    setJobs(previous =>
      previous.map(job =>
        job.id === updatedJob.id ? { ...job, ...updatedJob } : job
      )
    )

    setEditingJobId(null)
    setActionError('')
  }

  function handleEditClick(jobId) {
    setEditingJobId(previous =>
      previous === jobId ? null : jobId
    )

    setShowCreateForm(false)
  }

  // Close a job using the existing DELETE endpoint.
  async function handleCloseJob(job) {
    if (!job.is_active || closingJobId !== null) {
      return
    }

    const confirmed = window.confirm(
      `Close "${job.title}"?\n\n` +
      'The posting will become inactive, but its record ' +
      'and applications will be preserved.'
    )

    if (!confirmed) {
      return
    }

    setActionError('')
    setClosingJobId(job.id)

    try {
      await closeJob(token, job.id)

      setJobs(previous =>
        previous.map(item =>
          item.id === job.id
            ? { ...item, is_active: false }
            : item
        )
      )

      if (editingJobId === job.id) {
        setEditingJobId(null)
      }
    } catch (err) {
      setActionError(
        `Could not close "${job.title}": ${err.message}`
      )
    } finally {
      setClosingJobId(null)
    }
  }

  
async function handleReopenJob(job) {
  if (job.is_active || closingJobId !== null) {
    return
  }

  const confirmed = window.confirm(
    `Reopen "${job.title}"?\n\n` +
    'The posting will become active and visible to candidates again.'
  )

  if (!confirmed) {
    return
  }

  setActionError('')
  setClosingJobId(job.id)

  try {
    const updatedJob = await reopenJob(token, job.id)

    setJobs(previous =>
      previous.map(item =>
        item.id === job.id ? { ...item, ...updatedJob } : item
      )
    )
  } catch (err) {
    setActionError(
      `Could not reopen "${job.title}": ${err.message}`
    )
  } finally {
    setClosingJobId(null)
  }
}


  // Open the applicants list for the selected job.
  async function fetchApplicants(jobId, filters) {
    const requestId = ++applicantRequestId.current
    setApplicantsError('')
    setApplicantsLoading(true)

    try {
      const data = await getJobApplicants(token, jobId, filters)

      if (requestId === applicantRequestId.current) {
        setApplicants(data)
        const isUnfiltered =
          (!filters.statuses || filters.statuses.length === 0) &&
          !(filters.language && filters.language.trim())
        if (isUnfiltered) {
          const counts = {}
          for (const app of data) {
            counts[app.status] = (counts[app.status] || 0) + 1
          }
          setStatusCounts(counts)
          setTotalApplicantsCount(data.length)
        }
      }
    } catch (err) {
      if (requestId === applicantRequestId.current) {
        setApplicantsError(err.message)
      }
    } finally {
      if (requestId === applicantRequestId.current) {
        setApplicantsLoading(false)
      }
    }
  }

  async function handleViewApplicants(jobId) {
    if (selectedJobId === jobId) {
      applicantRequestId.current++
      setSelectedJobId(null)
      setApplicants([])
      setApplicantsError('')
      setApplicantsLoading(false)
      return
    }

    setSelectedJobId(jobId)
    setApplicants([])
    setSelectedStatuses([])
    setLanguageFilter('')
    setApplicantSortBy('applied_at')
    setApplicantSortOrder('desc')
    setStatusCounts({})
    setTotalApplicantsCount(0)

    await fetchApplicants(jobId, {
      statuses: [],
      language: '',
      sortBy: 'applied_at',
      sortOrder: 'desc',
    })
  }

  function handleToggleStatusFilter(status) {
    const nextStatuses = selectedStatuses.includes(status)
      ? selectedStatuses.filter((s) => s !== status)
      : [...selectedStatuses, status]
    setSelectedStatuses(nextStatuses)
    fetchApplicants(selectedJobId, {
      statuses: nextStatuses,
      language: languageFilter,
      sortBy: applicantSortBy,
      sortOrder: applicantSortOrder,
    })
  }

  function handleClearStatusFilter() {
    setSelectedStatuses([])
    fetchApplicants(selectedJobId, {
      statuses: [],
      language: languageFilter,
      sortBy: applicantSortBy,
      sortOrder: applicantSortOrder,
    })
  }

  function handleLanguageFilterChange(value) {
    setLanguageFilter(value)
    if (languageDebounceTimer.current) {
      clearTimeout(languageDebounceTimer.current)
    }

    const runFetch = () =>
      fetchApplicants(selectedJobId, {
        statuses: selectedStatuses,
        language: value,
        sortBy: applicantSortBy,
        sortOrder: applicantSortOrder,
      })

    if (!value.trim()) {
      runFetch()
    } else {
      languageDebounceTimer.current = setTimeout(runFetch, 300)
    }
  }

  function handleSortByChange(value) {
    setApplicantSortBy(value)
    fetchApplicants(selectedJobId, {
      statuses: selectedStatuses,
      language: languageFilter,
      sortBy: value,
      sortOrder: applicantSortOrder,
    })
  }

  function handleSortOrderChange(value) {
    setApplicantSortOrder(value)
    fetchApplicants(selectedJobId, {
      statuses: selectedStatuses,
      language: languageFilter,
      sortBy: applicantSortBy,
      sortOrder: value,
    })
  }

  function handleClearAllApplicantFilters() {
    setSelectedStatuses([])
    setLanguageFilter('')
    setApplicantSortBy('applied_at')
    setApplicantSortOrder('desc')
    fetchApplicants(selectedJobId, {
      statuses: [],
      language: '',
      sortBy: 'applied_at',
      sortOrder: 'desc',
    })
  }


  async function handleOpenResumeModal(jobId, application) {
    setResumeModal({
      isOpen: true,
      applicantName:
        application.applicant_name ||
        `Applicant #${application.applicant_id}`,
      resumeName:
        application.resume_name || `Resume #${application.resume_id}`,
      blob: null,
      isLoading: true,
      error: '',
    })

    try {
      const blob = await getApplicantResume(token, jobId, application.id)
      setResumeModal((prev) => ({
        ...prev,
        blob,
        isLoading: false,
      }))
    } catch (err) {
      setResumeModal((prev) => ({
        ...prev,
        isLoading: false,
        error: err.message || 'Failed to load resume.',
      }))
    }
  }

  function handleCloseResumeModal() {
    setResumeModal({
      isOpen: false,
      applicantName: '',
      resumeName: '',
      blob: null,
      isLoading: false,
      error: '',
    })
  }

  function toggleCoverLetter(applicationId) {
    setExpandedCoverLetterId((prev) =>
      prev === applicationId ? null : applicationId
    )
  }

  async function handleUpdateApplicationStatus(jobId, applicationId, newStatus) {
    setUpdatingApplicationId(applicationId)

    if (feedbackTimers.current[applicationId]) {
      clearTimeout(feedbackTimers.current[applicationId])
    }

    try {
      const updatedApplication = await updateApplicantStatus(
        token,
        applicationId,
        newStatus
      )

      setApplicants((previousApplicants) =>
        previousApplicants.map((application) =>
          application.id === applicationId
            ? {
                ...application,
                status: updatedApplication.status,
                updated_at: updatedApplication.updated_at,
                updated_by_id: updatedApplication.updated_by_id,
                updated_by_name: updatedApplication.updated_by_name,
              }
            : application
        )
      )

      setDetailApplication((prev) =>
        prev && prev.id === applicationId
          ? {
              ...prev,
              status: updatedApplication.status,
              updated_at: updatedApplication.updated_at,
              updated_by_id: updatedApplication.updated_by_id,
              updated_by_name: updatedApplication.updated_by_name,
            }
          : prev
      )

      setStatusFeedback((prev) => ({
        ...prev,
        [applicationId]: {
          type: 'success',
          message: `Status: ${updatedApplication.status}`,
        },
      }))

      feedbackTimers.current[applicationId] = setTimeout(() => {
        setStatusFeedback((prev) => {
          const next = { ...prev }
          delete next[applicationId]
          return next
        })
      }, 3500)
    } catch (error) {
      setStatusFeedback((prev) => ({
        ...prev,
        [applicationId]: {
          type: 'error',
          message: error.message || 'Failed to update',
        },
      }))

      feedbackTimers.current[applicationId] = setTimeout(() => {
        setStatusFeedback((prev) => {
          const next = { ...prev }
          delete next[applicationId]
          return next
        })
      }, 5000)
    } finally {
      setUpdatingApplicationId(null)
    }
  }


  return (
    <div className="flex flex-col gap-6">
      {/* Dashboard heading */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">
            Recruiter Dashboard
          </h1>
          <p className="text-sm text-gray-600">
            Create jobs, manage postings, review applicants, and update your profile.
          </p>
        </div>
        {activeTab === 'postings' && (
          <button
            type="button"
            onClick={() => {
              setShowCreateForm(previous => !previous)
              setEditingJobId(null)
            }}
            className="rounded-md bg-purple-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-purple-700"
          >
            {showCreateForm ? 'Cancel' : '+ Create Job'}
          </button>
        )}
      </div>

      {/* Dashboard Tabs */}
      <div role="tablist" aria-label="Recruiter dashboard sections" className="flex gap-1 border-b border-gray-200">
        {[
          { id: 'postings', label: 'My Job Postings' },
          { id: 'profile', label: 'My Profile' },
        ].map((tab) => {
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition ${
                isActive
                  ? 'border-purple-600 text-purple-700'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {activeTab === 'profile' ? (
        <ProfileSection token={token} isRecruiter />
      ) : (
        <>
      {showCreateForm && (
        <CreateJobForm
          token={token}
          defaultCompanyName={recruiterCompany}
          onCreated={handleJobCreated}
          onCancel={() => setShowCreateForm(false)}
        />
      )}

      {/* Statistics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Total Jobs
          </p>
          <p className="mt-1 text-2xl font-semibold text-gray-900">
            {jobs.length}
          </p>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Active Jobs
          </p>
          <p className="mt-1 text-2xl font-semibold text-emerald-600">
            {activeJobs.length}
          </p>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Closed Jobs
          </p>
          <p className="mt-1 text-2xl font-semibold text-gray-600">
            {closedJobs.length}
          </p>
        </div>
      </div>

      {/* Global action errors */}
      {actionError && (
        <p
          role="alert"
          className="rounded-md bg-red-50 p-3 text-sm text-red-700"
        >
          {actionError}
        </p>
      )}

      {/* Job postings */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-medium text-gray-900">
              My Job Postings
            </h2>
            <span className="text-xs text-gray-500">
              {jobs.length} {jobs.length === 1 ? 'posting' : 'postings'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="recruiter-postings-sort" className="text-xs text-gray-500">
              Order by:
            </label>
            <select
              id="recruiter-postings-sort"
              aria-label="Order job postings by"
              value={postingsSortBy}
              onChange={(e) => setPostingsSortBy(e.target.value)}
              className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
            >
              <option value="recent_application">Most Recent Applications</option>
              <option value="posted_at">Newest Postings</option>
            </select>
          </div>
        </div>

        {loading && (
          <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
            Loading your jobs…
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-md bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        {!loading && !error && jobs.length === 0 && (
          <div className="rounded-lg border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
            You haven't created any job postings yet.
          </div>
        )}

        {!loading && !error && jobs.map(job => (
          <article
            key={job.id}
            className="rounded-lg border border-gray-200 bg-white p-5 sm:p-6 shadow-sm"
          >
            {/* Job header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-gray-900">
                    {job.title}
                  </h3>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      job.is_active
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                        : 'bg-red-50 text-red-700 ring-1 ring-red-600/20'
                    }`}
                  >
                    {job.is_active ? 'Active' : 'Closed'}
                  </span>
                </div>

                <p className="mt-1 text-xs text-gray-500">
                  {job.company_name} · {job.location} · <span className="text-gray-400">Job ID #{job.id}</span>
                  {' · '}
                  <span className="font-medium text-gray-600">
                    {job.application_count ?? 0}{' '}
                    {(job.application_count ?? 0) === 1 ? 'applicant' : 'applicants'}
                  </span>
                  {job.latest_application_at && (
                    <span className="text-gray-400">
                      {' · '}Latest application {new Date(job.latest_application_at).toLocaleDateString()}
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Specifications Grid */}
            <div className="my-4 grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-3.5 text-xs sm:grid-cols-4">
              <div>
                <span className="text-gray-500">Category:</span>
                <p className="font-medium text-gray-900">{job.category || '—'}</p>
              </div>

              <div>
                <span className="text-gray-500">Job Type:</span>
                <p className="font-medium text-gray-900">{job.job_type || '—'}</p>
              </div>

              <div>
                <span className="text-gray-500">Schedule:</span>
                <p className="font-medium text-gray-900">{job.job_schedule || '—'}</p>
              </div>

              <div>
                <span className="text-gray-500">Work Hours:</span>
                <p className="font-medium text-gray-900">
                  {job.min_hours_per_week != null || job.max_hours_per_week != null
                    ? `${job.min_hours_per_week ?? 'N/A'} – ${job.max_hours_per_week ?? 'N/A'} hrs/wk`
                    : 'N/A'}
                </p>
              </div>

              <div className="col-span-2 sm:col-span-2">
                <span className="text-gray-500">Salary Range:</span>
                <p className="font-medium text-gray-900">
                  {job.salary_min != null || job.salary_max != null
                    ? `$${job.salary_min?.toLocaleString() ?? 'N/A'} – $${job.salary_max?.toLocaleString() ?? 'N/A'} CAD`
                    : 'N/A'}
                </p>
              </div>

              <div className="col-span-2 sm:col-span-2">
                <span className="text-gray-500">Application Deadline:</span>
                <p className="font-medium text-gray-900">
                  {formatDeadline(job.deadline) || 'No deadline'}
                </p>
              </div>
            </div>

            {/* Job action buttons */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleEditClick(job.id)}
                className="rounded-md bg-purple-600 px-3 py-1.5 text-xs sm:text-sm font-medium text-white transition hover:bg-purple-700"
              >
                {editingJobId === job.id
                  ? 'Cancel Editing'
                  : 'Edit Job'}
              </button>

              <button
                type="button"
                onClick={() => handleViewApplicants(job.id)}
                className={`rounded-md border px-3 py-1.5 text-xs sm:text-sm font-medium transition ${
                  selectedJobId === job.id
                    ? 'border-purple-300 bg-purple-50 text-purple-700'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {selectedJobId === job.id
                  ? 'Hide Applicants'
                  : 'View Applicants'}
              </button>

              <button
                type="button"
                onClick={() =>
                  setExpandedDescJobId(prev => (prev === job.id ? null : job.id))
                }
                className={`rounded-md border px-3 py-1.5 text-xs sm:text-sm font-medium transition ${
                  expandedDescJobId === job.id
                    ? 'border-purple-300 bg-purple-50 text-purple-700'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {expandedDescJobId === job.id
                  ? 'Hide Description'
                  : 'View Description'}
              </button>

              {job.is_active ? (
                <button
                  type="button"
                  onClick={() => handleCloseJob(job)}
                  disabled={closingJobId !== null}
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs sm:text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                >
                  {closingJobId === job.id ? 'Closing…' : 'Close Job'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleReopenJob(job)}
                  disabled={closingJobId !== null}
                  className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs sm:text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
                >
                  {closingJobId === job.id ? 'Reopening…' : 'Reopen Job'}
                </button>
              )}
            </div>

            {/* Expanded Job Description preview */}
            {expandedDescJobId === job.id && (
              <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50/70 p-4">
                <div className="flex items-center justify-between border-b border-gray-200/80 pb-2 mb-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-gray-600">
                    Job Description
                  </span>
                  <span className="text-[11px] text-gray-400">Formatted Markdown Preview</span>
                </div>
                <div className="max-h-72 overflow-y-auto">
                  <MarkdownView content={job.description} />
                </div>
              </div>
            )}

            {/* Edit Job form */}
            {editingJobId === job.id && (
              <div className="mt-4 border-t border-gray-100 pt-3">
                <EditJobForm
                  key={job.id}
                  token={token}
                  job={job}
                  onUpdated={handleJobUpdated}
                  onCancel={() => setEditingJobId(null)}
                />
              </div>
            )}

            {/* Applicants section */}
            {selectedJobId === job.id && (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-gray-900">
                    Applicants for {job.title}
                    {!applicantsLoading && applicants.length > 0 && (
                      <span className="ml-2 rounded-full bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700">
                        {applicants.length}
                      </span>
                    )}
                  </h4>
                </div>

                {/* Filter & Sort Toolbar */}
                {totalApplicantsCount > 0 && (
                  <div className="mb-3 space-y-2.5 rounded-md border border-gray-200 bg-gray-50/70 p-3">
                    {/* Status Pills with Counts */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleClearStatusFilter}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                          selectedStatuses.length === 0
                            ? 'bg-purple-600 text-white'
                            : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-100'
                        }`}
                      >
                        All ({totalApplicantsCount})
                      </button>
                      {['Applied', 'Under Review', 'Interview', 'Offered', 'Rejected'].map((status) => {
                        const count = statusCounts[status] || 0
                        const isSelected = selectedStatuses.includes(status)
                        return (
                          <button
                            key={status}
                            type="button"
                            onClick={() => handleToggleStatusFilter(status)}
                            className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                              isSelected
                                ? 'bg-purple-600 text-white'
                                : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-100'
                            }`}
                          >
                            {status} ({count})
                          </button>
                        )
                      })}
                    </div>

                    {/* Language Filter & Sort Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="relative flex-1 min-w-[180px] max-w-xs">
                        <input
                          type="text"
                          value={languageFilter}
                          onChange={(e) => handleLanguageFilterChange(e.target.value)}
                          placeholder="Filter by language (e.g. English)..."
                          aria-label="Filter applicants by language"
                          className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-800 outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
                        />
                        {languageFilter && (
                          <button
                            type="button"
                            onClick={() => handleLanguageFilterChange('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-600"
                            aria-label="Clear language filter"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <label htmlFor={`sort-by-${job.id}`} className="text-xs text-gray-500">
                          Sort:
                        </label>
                        <select
                          id={`sort-by-${job.id}`}
                          value={applicantSortBy}
                          onChange={(e) => handleSortByChange(e.target.value)}
                          className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
                        >
                          <option value="applied_at">Application Date</option>
                          <option value="status">Pipeline Status</option>
                        </select>

                        <select
                          id={`sort-order-${job.id}`}
                          aria-label="Sort order"
                          value={applicantSortOrder}
                          onChange={(e) => handleSortOrderChange(e.target.value)}
                          className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
                        >
                          <option value="desc">
                            {applicantSortBy === 'applied_at' ? 'Newest First' : 'Descending'}
                          </option>
                          <option value="asc">
                            {applicantSortBy === 'applied_at' ? 'Oldest First' : 'Ascending'}
                          </option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {applicantsLoading && applicants.length === 0 && (
                  <div className="py-4 text-center text-xs text-gray-500">
                    Loading applicants…
                  </div>
                )}

                {applicantsError && (
                  <p
                    role="alert"
                    className="mb-3 rounded-md bg-red-50 p-2.5 text-xs text-red-700"
                  >
                    {applicantsError}
                  </p>
                )}

                {!applicantsLoading &&
                  !applicantsError &&
                  applicants.length === 0 && (
                    <div className="flex items-center justify-between rounded-md bg-gray-50 p-3 text-xs text-gray-500">
                      <span>
                        {totalApplicantsCount === 0
                          ? 'No applicants yet.'
                          : 'No applicants match your filters.'}
                      </span>
                      {totalApplicantsCount > 0 && (
                        <button
                          type="button"
                          onClick={handleClearAllApplicantFilters}
                          className="font-medium text-purple-600 hover:text-purple-700"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  )}

                {!applicantsError &&
                  applicants.length > 0 && (
                    <div
                      className={`max-h-80 overflow-y-auto divide-y divide-gray-100 rounded-md border border-gray-200 bg-white transition-opacity ${
                        applicantsLoading ? 'opacity-60' : 'opacity-100'
                      }`}
                    >
                      {applicants.map((application) => (
                        <div
                          key={application.id}
                          className="p-3 transition hover:bg-gray-50/70"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                            {/* Left: Applicant details */}
                            <div className="flex min-w-0 items-center gap-2">
                              <ApplicationStatusBadge status={application.status} />
                              <span className="truncate text-sm font-medium text-gray-900">
                                {application.applicant_name ||
                                  `Applicant #${application.applicant_id}`}
                              </span>
                              {application.applicant_email && (
                                <span
                                  className="hidden text-xs text-gray-500 sm:inline truncate max-w-[200px]"
                                  title={application.applicant_email}
                                >
                                  · {application.applicant_email}
                                </span>
                              )}
                              <span className="text-xs text-gray-400">
                                · {new Date(application.applied_at).toLocaleDateString()}
                              </span>
                              {application.languages?.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 ml-1">
                                  {application.languages.map((lang, idx) => (
                                    <span
                                      key={idx}
                                      className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700"
                                    >
                                      {lang.language}
                                      {lang.fluency_level ? ` (${lang.fluency_level})` : ''}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Right: Actions & Status */}
                            <div className="flex items-center gap-2 shrink-0">
                              {/* Scoped status feedback notice */}
                              {statusFeedback[application.id] && (
                                <span
                                  role={
                                    statusFeedback[application.id].type === 'error'
                                      ? 'alert'
                                      : 'status'
                                  }
                                  className={`rounded px-2 py-0.5 text-xs font-medium ${
                                    statusFeedback[application.id].type === 'error'
                                      ? 'bg-red-50 text-red-700'
                                      : 'bg-green-50 text-green-700'
                                  }`}
                                >
                                  {statusFeedback[application.id].type === 'success' ? '✓ ' : '⚠ '}
                                  {statusFeedback[application.id].message}
                                </span>
                              )}

                              <label htmlFor={`application-status-${application.id}`} className="sr-only">
                                Application Status
                              </label>
                              <select
                                id={`application-status-${application.id}`}
                                value={application.status}
                                onChange={(event) =>
                                  handleUpdateApplicationStatus(
                                    job.id,
                                    application.id,
                                    event.target.value
                                  )
                                }
                                disabled={updatingApplicationId === application.id}
                                className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 disabled:opacity-50"
                              >
                                <option value="Applied">Applied</option>
                                <option value="Under Review">Under Review</option>
                                <option value="Interview">Interview</option>
                                <option value="Offered">Offered</option>
                                <option value="Rejected">Rejected</option>
                              </select>

                              <button
                                type="button"
                                onClick={() => setDetailApplication({ ...application, job_id: job.id })}
                                className="rounded-md border border-purple-200 bg-purple-50 px-2.5 py-1 text-xs font-medium text-purple-700 transition hover:bg-purple-100"
                              >
                                View Details
                              </button>

                              {application.resume_id != null && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenResumeModal(job.id, application)}
                                  className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 transition hover:bg-gray-50 hover:text-purple-600"
                                >
                                  View Resume
                                </button>
                              )}

                              {application.cover_letter && (
                                <button
                                  type="button"
                                  onClick={() => toggleCoverLetter(application.id)}
                                  className={`rounded-md border px-2 py-1 text-xs font-medium transition ${
                                    expandedCoverLetterId === application.id
                                      ? 'border-purple-300 bg-purple-50 text-purple-700'
                                      : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100'
                                  }`}
                                >
                                  {expandedCoverLetterId === application.id
                                    ? 'Hide Letter'
                                    : 'Cover Letter'}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Expanded Cover Letter */}
                          {expandedCoverLetterId === application.id && (
                            <div className="mt-2.5 rounded-md border border-gray-200 bg-gray-50 p-3 text-xs">
                              <p className="font-semibold text-gray-700 mb-1">
                                Cover Letter:
                              </p>
                              <p className="whitespace-pre-wrap text-gray-600">
                                {application.cover_letter}
                              </p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            )}
          </article>
        ))}
      </section>
        </>
      )}

      {/* Detailed Applicant Modal */}
      <ApplicantDetailModal
        isOpen={detailApplication !== null}
        onClose={() => setDetailApplication(null)}
        application={detailApplication}
        onOpenResume={() => {
          if (detailApplication) {
            handleOpenResumeModal(detailApplication.job_id, detailApplication)
          }
        }}
        onUpdateStatus={(newStatus) => {
          if (detailApplication) {
            handleUpdateApplicationStatus(
              detailApplication.job_id,
              detailApplication.id,
              newStatus
            )
          }
        }}
        isUpdatingStatus={
          detailApplication !== null && updatingApplicationId === detailApplication.id
        }
      />

      {/* In-app Resume Viewer Modal */}
      <ResumeViewerModal
        isOpen={resumeModal.isOpen}
        onClose={handleCloseResumeModal}
        pdfBlob={resumeModal.blob}
        applicantName={resumeModal.applicantName}
        resumeName={resumeModal.resumeName}
        isLoading={resumeModal.isLoading}
        error={resumeModal.error}
      />
    </div>
  )
}
