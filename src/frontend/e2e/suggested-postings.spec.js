import { expect, test } from '@playwright/test'

import {
    createUser,
    createJob,
    closeJob,
    loginViaUi,
    jobCard,
    searchJobs,
} from './helpers.js'


// Select the AI recommendation sorting option
async function selectSuggestedPostings(page) {

    await page.getByRole('button', {
        name: /^Order/,
    }).click()

    await page.getByRole('button', {
        name: 'Suggested Postings',
        exact: true,
    }).click()
}


// Acceptance Criterion 1:
// Candidates can filter job postings by AI suggestions.
test('candidate can select Suggested Postings', async ({
    page,
    request,
}) => {

    const recruiter = await createUser(request, {
        isRecruiter: true,
    })

    const candidate = await createUser(request)
    const job = await createJob(request, recruiter)

    try {
        await loginViaUi(page, candidate)
        await page.goto('/jobs')

        await searchJobs(page, job.title)

        await expect(jobCard(page, job.title)).toBeVisible()

        // Verify that the correct backend endpoint is called
        const responsePromise = page.waitForResponse((response) => {

            const url = new URL(response.url())

            return (
                url.pathname === '/api/jobs' &&
                url.searchParams.get('sort_by') === 'suggestion' &&
                url.searchParams.get('sort_order') === 'desc' &&
                response.request().method() === 'GET'
            )
        })

        await selectSuggestedPostings(page)

        const response = await responsePromise

        expect(response.ok()).toBeTruthy()

        const data = await response.json()

        expect(data.jobs.length).toBeGreaterThan(0)

        expect(
            data.jobs.every((job) => job.ai_suggested)
        ).toBeTruthy()

        await expect(jobCard(page, job.title)).toBeVisible()

    } finally {
        await closeJob(request, recruiter, job.id)
    }
})


// Acceptance Criterion 2:
// Each recommended posting contains a justification.
test('suggested posting displays its personalized explanation', async ({
    page,
    request,
}) => {

    const recruiter = await createUser(request, {
        isRecruiter: true,
    })

    const candidate = await createUser(request)
    const job = await createJob(request, recruiter)

    try {
        await loginViaUi(page, candidate)
        await page.goto('/jobs')

        await searchJobs(page, job.title)

        await expect(jobCard(page, job.title)).toBeVisible()

        const responsePromise = page.waitForResponse((response) => {

            const url = new URL(response.url())

            return (
                url.pathname === '/api/jobs' &&
                url.searchParams.get('sort_by') === 'suggestion' &&
                response.request().method() === 'GET'
            )
        })

        await selectSuggestedPostings(page)

        const response = await responsePromise

        expect(response.ok()).toBeTruthy()

        const data = await response.json()

        const suggestedJob = data.jobs.find(
            (item) => item.id === job.id
        )

        expect(suggestedJob).toBeDefined()
        expect(suggestedJob.ai_suggested).toBe(true)

        expect(
            suggestedJob.suggestion_justification.trim().length
        ).toBeGreaterThan(0)

        const card = jobCard(page, job.title)

        await expect(
            card.getByText('AI Suggested', { exact: true })
        ).toBeVisible()

        await expect(
            card.getByTestId('suggestion-justification')
        ).toHaveText(suggestedJob.suggestion_justification)

        // Open the selected job details
        await card.getByRole('heading', {
            name: job.title,
            exact: true,
        }).click()

        // The explanation appears in both card and details
        await expect(
            page.getByTestId('suggestion-justification')
        ).toHaveCount(2)

    } finally {
        await closeJob(request, recruiter, job.id)
    }
})


// Regression test:
// Switching back to normal sorting removes AI explanations.
test('normal sorting does not display AI suggestion badges', async ({
    page,
    request,
}) => {

    const recruiter = await createUser(request, {
        isRecruiter: true,
    })

    const candidate = await createUser(request)
    const job = await createJob(request, recruiter)

    try {
        await loginViaUi(page, candidate)
        await page.goto('/jobs')

        await searchJobs(page, job.title)

        await expect(jobCard(page, job.title)).toBeVisible()

        await selectSuggestedPostings(page)

        await expect(
            jobCard(page, job.title).getByTestId('job-suggestion')
        ).toBeVisible()

        await page.getByRole('button', {
            name: /^Suggested Postings/,
        }).click()

        await page.getByRole('button', {
            name: 'Newest First',
            exact: true,
        }).click()

        await expect(jobCard(page, job.title)).toBeVisible()

        await expect(
            page.getByTestId('job-suggestion')
        ).toHaveCount(0)

    } finally {
        await closeJob(request, recruiter, job.id)
    }
})