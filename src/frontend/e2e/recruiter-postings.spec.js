import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { API, closeJob, createApplication, createJob, createUser, json, loginViaUi, searchJobs } from './helpers.js'

const postingCard = (page, title) => page.getByRole('article').filter({
  has: page.getByRole('heading', { name: title, exact: true }),
})

test('recruiter reviews an applicant resume and closes and reopens a posting', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const candidate = await createUser(request)
  const job = await createJob(request, recruiter)
  await createApplication(request, candidate, job)
  await loginViaUi(page, recruiter)

  await page.goto(`/jobs/${job.id}`)
  await expect(page.getByRole('heading', { name: job.title, exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Apply Now', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()

  const posting = postingCard(page, job.title)
  await posting.getByRole('button', { name: 'View Applicants', exact: true }).click()
  await expect(posting.getByText(`· ${candidate.email}`, { exact: true })).toBeVisible()
  await posting.getByRole('button', { name: 'View Resume', exact: true }).click()
  const modal = page.getByRole('dialog', { name: /Resume/ })
  await expect(modal).toBeVisible()
  await expect(modal.locator('iframe')).toHaveAttribute('src', /^blob:/)
  await modal.getByRole('button', { name: 'Close modal', exact: true }).click()
  await expect(modal).toBeHidden()

  page.once('dialog', (dialog) => dialog.accept())
  await posting.getByRole('button', { name: 'Close Job', exact: true }).click()
  await expect(posting.getByText('Closed', { exact: true })).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await posting.getByRole('button', { name: 'Reopen Job', exact: true }).click()
  await expect(posting.getByText('Active', { exact: true })).toBeVisible()
  await page.reload()
  await expect(posting.getByText('Active', { exact: true })).toBeVisible()
})

test('recruiter can create and edit a job posting', async ({ page, request }) => {
  await loginViaUi(page, await createUser(request, { isRecruiter: true }))
  await page.getByRole('button', { name: '+ Create Job', exact: true }).click()
  const form = page.locator('form').filter({
    has: page.getByRole('heading', { name: 'Create Job Posting', exact: true }),
  })
  const title = `Created E2E Job ${randomUUID()}`
  await form.getByLabel('Job Title', { exact: true }).fill(title)
  await form.getByLabel('Company Name', { exact: true }).fill('E2E Company')
  await form.getByLabel('Location', { exact: true }).fill('Montreal, QC')
  await form.getByPlaceholder(/Describe the responsibilities/).fill('Build reliable products.')
  await form.getByRole('button', { name: 'Publish Job', exact: true }).click()
  const posting = postingCard(page, title)
  await expect(posting).toBeVisible()

  await posting.getByRole('button', { name: 'Edit Job', exact: true }).click()
  await posting.getByLabel('Job Title', { exact: true }).fill(`${title} Updated`)
  await posting.getByRole('button', { name: 'Save Changes', exact: true }).click()
  await expect(postingCard(page, `${title} Updated`)).toBeVisible()
  await page.reload()
  await expect(postingCard(page, `${title} Updated`)).toBeVisible()
  await expect(posting).toHaveCount(0)
})

test('recruiter can set, display, sort by, and clear a job application deadline', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  await loginViaUi(page, recruiter)
  await page.getByRole('button', { name: '+ Create Job', exact: true }).click()
  const form = page.locator('form').filter({
    has: page.getByRole('heading', { name: 'Create Job Posting', exact: true }),
  })
  const keyword = `Deadline E2E Job ${randomUUID()}`
  const title = `${keyword} Soon`
  const laterTitle = `${keyword} Later`
  const openTitle = `${keyword} Open`
  const futureDate = new Date(Date.now() + 36 * 60 * 60 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  const deadlineInputValue = `${futureDate.getFullYear()}-${pad(futureDate.getMonth() + 1)}-${pad(futureDate.getDate())}T${pad(futureDate.getHours())}:${pad(futureDate.getMinutes())}`

  await form.getByLabel('Job Title', { exact: true }).fill(title)
  await form.getByLabel('Company Name', { exact: true }).fill('Deadline Corp')
  await form.getByLabel('Location', { exact: true }).fill('Montreal, QC')
  await form.getByPlaceholder(/Describe the responsibilities/).fill('Handle deadline-sensitive work.')
  await form.getByLabel(/Application Deadline/).fill(deadlineInputValue)
  await form.getByRole('button', { name: 'Publish Job', exact: true }).click()

  const posting = postingCard(page, title)
  await expect(posting.getByText('Application Deadline:', { exact: true })).toBeVisible()
  await createJob(request, recruiter, {
    title: laterTitle,
    deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  })
  await createJob(request, recruiter, { title: openTitle })

  await page.goto('/jobs')
  await searchJobs(page, keyword)
  const cards = page.getByTestId('job-card').filter({ hasText: keyword })
  // The deadline-bearing job was created first, so the default newest sort disagrees.
  await expect(cards.getByRole('heading')).toHaveText([openTitle, laterTitle, title])
  await page.getByRole('button', { name: /^Order\b/ }).click()
  await page.getByRole('button', { name: 'Soonest Deadline', exact: true }).click()
  await expect(cards.getByRole('heading')).toHaveText([title, laterTitle, openTitle])
  await expect(cards.first().getByText(/^Deadline: /)).toBeVisible()
  await expect(cards.first().getByText('Closing soon', { exact: true })).toBeVisible()

  await page.goto('/dashboard')
  await posting.getByRole('button', { name: 'Edit Job', exact: true }).click()
  await expect(posting.getByLabel(/Application Deadline/)).toHaveValue(deadlineInputValue)
  await posting.getByRole('button', { name: 'Clear deadline', exact: true }).click()
  await posting.getByRole('button', { name: 'Save Changes', exact: true }).click()
  await page.reload()
  await expect(posting).toContainText('No deadline')
})

test('recruiter can edit a closed posting without replacing its elapsed deadline', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const now = Date.now()
  const deadline = new Date(now + 24 * 60 * 60 * 1000)
  deadline.setUTCSeconds(42, 789)
  const job = await createJob(request, recruiter, { deadline: deadline.toISOString() })
  await closeJob(request, recruiter, job.id)
  // Advance only the browser clock, so the form sees an elapsed deadline without
  // waiting or expiring the real API token. Backend coverage uses past data.
  await page.clock.setFixedTime(new Date(now + 48 * 60 * 60 * 1000))
  await loginViaUi(page, recruiter)
  const posting = postingCard(page, job.title)
  await expect(posting.getByText('Closed', { exact: true })).toBeVisible()
  await posting.getByRole('button', { name: 'Edit Job', exact: true }).click()
  const input = posting.getByLabel(/Application Deadline/)
  const originalInput = await input.inputValue()
  const updatedTitle = `${job.title} Edited`
  await posting.getByLabel('Job Title', { exact: true }).fill(updatedTitle)
  await input.fill('2020-01-01T12:00')
  await posting.getByRole('button', { name: 'Save Changes', exact: true }).click()
  await expect(posting.getByText('Application deadline must be in the future.')).toBeVisible()

  await input.fill(originalInput)
  await posting.getByRole('button', { name: 'Save Changes', exact: true }).click()
  await expect(postingCard(page, updatedTitle)).toBeVisible()
  const jobs = await json(await request.get(`${API}/jobs/mine`, { headers: recruiter.headers }))
  const edited = jobs.find(({ id }) => id === job.id)
  expect(edited.deadline).toBe(job.deadline)
  expect(edited.is_active).toBe(false)
})
