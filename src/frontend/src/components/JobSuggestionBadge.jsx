// Displays the personalized recommendation explanation
// returned by the backend recommendation service.

function JobSuggestionBadge({ job }) {

    // Only display recommendations for suggested jobs
    if (!job?.ai_suggested || !job?.suggestion_justification) {
        return null
    }

    return (
        <div
            data-testid="job-suggestion"
            className="mt-3 rounded-lg border border-purple-200 bg-purple-50 p-3"
        >
            <div className="flex items-center gap-1.5">

                {/* Recommendation icon */}
                <svg
                    className="h-4 w-4 text-purple-600"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    aria-hidden="true"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"
                    />
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M19 14l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2z"
                    />
                </svg>

                <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-700">
                    AI Suggested
                </span>

            </div>

            {/* Personalized recommendation justification */}
            <p className="mt-2 text-xs font-semibold text-purple-800">
                Why this job?
            </p>

            <p
                data-testid="suggestion-justification"
                className="mt-1 break-words text-xs leading-relaxed text-gray-700"
            >
                {job.suggestion_justification}
            </p>

        </div>
    )
}

export default JobSuggestionBadge