import { expect, test } from '@playwright/test'
import { API, createApplication, createJob, createUser, jobCard, json, loginViaUi, searchJobs } from './helpers.js'

// The analytics API interprets date ranges in UTC.
test.use({ timezoneId: 'UTC', locale: 'en-US' })

const interviewPrep = (page) => page.getByRole('link', { name: 'AI Interview Prep', exact: true }).click()
const analytics = (page) => page.getByRole('button', { name: 'View analytics', exact: true }).click()

async function sendAnswer(page, answer) {
  await page.getByPlaceholder('Type your answer or question').fill(answer)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

test('candidate starts an interview session and gets mock coaching on a practice answer', async ({ page, request }) => {
  const candidate = await createUser(request)
  const job = await createJob(request, await createUser(request, { isRecruiter: true }))
  const application = await createApplication(request, candidate, job)
  await loginViaUi(page, candidate)
  await interviewPrep(page)
  await page.getByRole('button', { name: 'New session', exact: true }).click()
  await expect(page).toHaveURL('/interview/new')
  await page.getByRole('combobox', { name: /Which application/ }).selectOption(String(application.id))
  await page.getByRole('button', { name: 'Start session', exact: true }).click()
  await expect(page).toHaveURL(/\/interview\/\d+$/)
  await expect(page.getByRole('heading', { name: job.title, exact: true })).toBeVisible()
  await expect(page.getByText('(offline mock mode)', { exact: true })).toBeVisible()

  const answer = 'I enjoy solving practical problems.'
  await sendAnswer(page, answer)
  await expect(page.getByText(answer, { exact: true })).toBeVisible()
  await expect(page.getByText('STAR method', { exact: true })).toBeVisible()
})

test('candidate can reopen a past interview and continue the conversation', async ({ page, request }) => {
  const candidate = await createUser(request)
  const job = await createJob(request, await createUser(request, { isRecruiter: true }))
  const application = await createApplication(request, candidate, job)
  const session = await json(await request.post(`${API}/interview/sessions`, {
    headers: candidate.headers,
    data: { application_id: application.id },
  }))
  const firstAnswer = 'I built a keyboard-friendly search interface.'
  await json(await request.post(`${API}/interview/sessions/${session.id}/messages`, {
    headers: candidate.headers,
    data: { content: firstAnswer },
  }))

  await loginViaUi(page, candidate)
  await interviewPrep(page)
  await expect(page.getByRole('heading', { name: 'Past sessions', exact: true })).toBeVisible()
  await page.getByRole('button', { name: new RegExp(job.title) }).click()
  await expect(page).toHaveURL(`/interview/${session.id}`)
  await expect(page.getByRole('heading', { name: job.title, exact: true })).toBeVisible()
  await expect(page.getByText(firstAnswer, { exact: true })).toBeVisible()
  await expect(page.getByText('STAR method', { exact: true })).toBeVisible()

  const nextAnswer = 'I added a clear focus order and tested it with keyboard users.'
  await sendAnswer(page, nextAnswer)
  await expect(page.getByText('Quantify results', { exact: true })).toBeVisible()
  await page.reload()
  for (const message of [firstAnswer, nextAnswer, 'Quantify results']) {
    await expect(page.getByText(message, { exact: true })).toBeVisible()
  }
})

test('analytics shows the candidate summary cards for an account with no activity', async ({ page, request }) => {
  await loginViaUi(page, await createUser(request))
  await analytics(page)
  await expect(page.getByRole('heading', { name: 'Analytics', exact: true })).toBeVisible()
  for (const title of ['Searches', 'Applications', 'Viewed postings', 'Salary distribution of applied positions']) {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  }
  await expect(page.getByText('No searches in this period.', { exact: true })).toBeVisible()
  await expect(page.getByText('No applications with a listed salary in this period.', { exact: true })).toBeVisible()
})

test('analytics reports recorded activity and supports independent date and grouping filters', async ({ page, request }) => {
  const candidate = await createUser(request)
  const job = await createJob(request, await createUser(request, { isRecruiter: true }))
  await createApplication(request, candidate, job)
  await loginViaUi(page, candidate)

  await page.getByRole('link', { name: 'Browse Jobs', exact: true }).click()
  await searchJobs(page, job.title)
  const view = page.waitForResponse((response) =>
    new URL(response.url()).pathname === `/api/jobs/${job.id}/view` && response.ok(),
  )
  await jobCard(page, job.title).getByRole('heading', { name: job.title, exact: true }).click()
  await view
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await analytics(page)

  const chart = (unit, period) => page.getByRole('img', {
    name: `Bar chart of ${unit} per ${period}. The peak is 1.`, exact: true,
  })
  await expect(chart('searches', 'day')).toBeVisible()
  await expect(chart('applications', 'day')).toBeVisible()
  await expect(chart('postings viewed', 'day')).toBeVisible()
  await expect(page.getByText('$80,000', { exact: true })).toBeVisible()
  await expect(page.getByText('Based on the midpoint salary of 1 application.', { exact: true })).toBeVisible()
  await expect(page.getByText(job.category, { exact: true })).toBeVisible()
  await expect(page.getByText(job.location, { exact: true })).toBeVisible()

  await page.getByRole('combobox', { name: 'Applications granularity', exact: true }).selectOption('week')
  await expect(chart('applications', 'week')).toBeVisible()
  await page.getByLabel('Applications start date', { exact: true }).fill('2000-01-01')
  await page.getByLabel('Applications end date', { exact: true }).fill('2000-01-02')
  await expect(page.getByText('No applications in this period.', { exact: true })).toBeVisible()
  await expect(chart('searches', 'day')).toBeVisible()
  await expect(chart('postings viewed', 'day')).toBeVisible()
})
