import { expect, test } from '@playwright/test'
import {
  API, createApplication, createJob, createResume, createUser, jobCard, jobSearchField,
  json, loginViaUi, searchJobs,
} from './helpers.js'

const browseJobs = (page) => page.getByRole('link', { name: 'Browse Jobs', exact: true }).click()

test('candidate searches, opens a posting, submits a resume and cannot apply twice', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const job = await createJob(request, recruiter)
  const candidate = await createUser(request)
  const resume = await createResume(request, candidate)
  await loginViaUi(page, candidate)
  await browseJobs(page)
  await searchJobs(page, job.title)
  await jobCard(page, job.title).getByRole('heading', { name: job.title, exact: true }).click()
  await page.getByRole('link', { name: 'Expand', exact: true }).click()
  await expect(page).toHaveURL(`/jobs/${job.id}`)
  await expect(page.getByRole('heading', { name: job.title, exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Apply Now', exact: true }).click()
  await expect(page).toHaveURL(`/jobs/${job.id}/apply`)
  await expect(page.getByRole('heading', { name: 'Submit Your Application', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Submit Application', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Your application was submitted successfully!')

  const applications = await json(await request.get(`${API}/applications/me`, { headers: candidate.headers }))
  expect(applications).toHaveLength(1)
  expect(applications[0]).toMatchObject({ job_id: job.id, resume_id: resume.id })
  await page.getByRole('button', { name: /Back to Posting/ }).click()
  await expect(page.getByRole('button', { name: 'Already applied', exact: true })).toBeDisabled()
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  const row = page.getByRole('listitem').filter({ hasText: job.title })
  await expect(row.getByText('Applied', { exact: true })).toBeVisible()
})

test('search gives meaningful empty results and reset restores jobs', async ({ page, request }) => {
  const job = await createJob(request, await createUser(request, { isRecruiter: true }))
  await loginViaUi(page, await createUser(request))
  await browseJobs(page)
  await expect(jobCard(page, job.title)).toBeVisible()
  await searchJobs(page, `no-such-${job.title}`)
  await expect(page.getByText('No jobs found matching your search.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(jobSearchField(page)).toHaveValue('')
  await expect(jobCard(page, job.title)).toBeVisible()
})

test('candidate filters jobs by category', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const data = await createJob(request, recruiter, { category: 'Data Science & AI' })
  const design = await createJob(request, recruiter, { category: 'Design' })
  await loginViaUi(page, await createUser(request))
  await browseJobs(page)
  await expect(jobCard(page, design.title)).toBeVisible()
  await expect(jobCard(page, data.title)).toBeVisible()
  await page.getByRole('button', { name: 'Category ▾', exact: true }).click()
  await page.getByRole('button', { name: 'Data Science & AI', exact: true }).click()
  await expect(jobCard(page, design.title)).toBeHidden()
  await expect(jobCard(page, data.title)).toBeVisible()
})

test('candidate filters applications and withdraws one', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const candidate = await createUser(request)
  const job = await createJob(request, recruiter)
  const application = await createApplication(request, candidate, job)
  await json(await request.patch(`${API}/applications/${application.id}/status`, {
    headers: recruiter.headers,
    data: { status: 'Interview' },
  }))

  await loginViaUi(page, candidate)
  const filter = page.getByRole('combobox').filter({ has: page.getByRole('option', { name: 'All statuses' }) })
  const row = page.getByRole('listitem').filter({ hasText: job.title })
  await filter.selectOption('Interview')
  await expect(row.getByText('Interview', { exact: true })).toBeVisible()
  await filter.selectOption('Applied')
  await expect(page.getByText('No applications with status "Applied".', { exact: true })).toBeVisible()
  await filter.selectOption('')
  page.once('dialog', (dialog) => dialog.accept())
  await row.getByRole('button', { name: 'Withdraw', exact: true }).click()
  await expect(page.getByText(`Application for "${job.title}" withdrawn.`, { exact: true })).toBeVisible()
  await expect(page.getByText('No applications submitted yet.', { exact: true })).toBeVisible()
})
