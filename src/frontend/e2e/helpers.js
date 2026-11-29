import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { BACKEND_URL } from '../playwright.config.js'

export const API = `${BACKEND_URL}/api`
export const PASSWORD = 'E2e@Pass123'

export async function json(response) {
  expect(response.ok(), `${response.url()}: ${response.status()} ${await response.text()}`).toBeTruthy()
  return response.json()
}

export async function createUser(request, { isRecruiter = false } = {}) {
  const email = `e2e-${randomUUID()}@example.com`
  await json(await request.post(`${API}/auth/register`, {
    data: { email_address: email, password: PASSWORD, is_recruiter: isRecruiter },
  }))
  const { access_token: token } = await json(await request.post(`${API}/auth/login`, {
    data: { email_address: email, password: PASSWORD },
  }))
  return { email, headers: { Authorization: `Bearer ${token}` } }
}

export async function createJob(request, recruiter, overrides = {}) {
  return json(await request.post(`${API}/jobs`, {
    headers: recruiter.headers,
    data: {
      title: `E2E Frontend Engineer ${randomUUID()}`,
      company_name: 'E2E Corp',
      description: 'A job posting created by the end-to-end test suite.',
      location: 'Montreal, QC',
      category: 'Software Engineering',
      job_type: 'Permanent',
      job_schedule: 'Full-time',
      salary_min: 70000,
      salary_max: 90000,
      ...overrides,
    },
  }))
}

export async function closeJob(request, recruiter, jobId) {
  await json(await request.delete(`${API}/jobs/${jobId}`, { headers: recruiter.headers }))
}

export async function getSavedJobIds(request, user) {
  return json(await request.get(`${API}/saved-jobs/ids`, { headers: user.headers }))
}

export async function saveJobViaApi(request, user, jobId) {
  await json(await request.post(`${API}/saved-jobs/${jobId}`, { headers: user.headers }))
}

export function resumeFile(name = 'resume.pdf') {
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF'),
  }
}

export async function createResume(request, candidate) {
  return json(await request.post(`${API}/profiles/me/resumes`, {
    headers: candidate.headers,
    multipart: { file: resumeFile() },
  }))
}

export async function createApplication(request, candidate, job) {
  const resume = await createResume(request, candidate)
  return json(await request.post(`${API}/jobs/${job.id}/apply`, {
    headers: candidate.headers,
    data: { resume_id: resume.id },
  }))
}

export async function notifications(request, user) {
  return json(await request.get(`${API}/notifications`, { headers: user.headers }))
}

// Logs in through the real form and waits for either role's dashboard.
export async function loginViaUi(page, user) {
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page.getByRole('heading', { name: /^(Recruiter )?Dashboard$/ })).toBeVisible()
}

export const jobSearchField = (page) => page.getByPlaceholder('Describe the job you want')
export const jobCard = (page, title) => page.getByTestId('job-card').filter({
  has: page.getByRole('heading', { name: title, exact: true }),
})

export async function searchJobs(page, keyword) {
  await expect(page.getByText('Loading jobs…', { exact: true })).toBeHidden()
  await jobSearchField(page).fill(keyword)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
}

// Opens the job browsing page and narrows the list to a single posting.
export async function searchJobByTitle(page, title) {
  await page.goto('/jobs')
  await searchJobs(page, title)
  const card = jobCard(page, title)
  await expect(card).toBeVisible()
  return card
}

export async function openSavedJobsTab(page) {
  await page.goto('/dashboard')
  await page.getByRole('tab', { name: 'Saved Jobs' }).click()
  const section = page.getByTestId('saved-jobs-section')
  await expect(section).toBeVisible()
  await expect(section.getByText('Loading saved jobs…')).toHaveCount(0)
  return section
}

export const notificationBell = (page) => page.getByRole('button', {
  name: /^Notifications \(\d+ unread\)$/,
})

export const notificationRow = (page, title) => page.getByRole('listitem').filter({
  has: page.getByText(title, { exact: true }),
})
