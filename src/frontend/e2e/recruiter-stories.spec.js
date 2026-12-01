import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import {
  API,
  createApplication,
  createJob,
  createResume,
  createUser,
  json,
  loginViaUi,
} from './helpers.js'

const postingCard = (page, title) => page.getByRole('article').filter({
  has: page.getByRole('heading', { name: title, exact: true }),
})

test('recruiter manages company profile info and candidate can view it', async ({ page, browser, baseURL, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const candidate = await createUser(request)
  const job = await createJob(request, recruiter)

  await loginViaUi(page, recruiter)
  await page.getByRole('tab', { name: 'My Profile', exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('First Name', { exact: true }).fill('Claire')
  await page.getByLabel('Last Name', { exact: true }).fill('Martin')
  await page.getByLabel('Company', { exact: true }).fill('Northstar Labs')
  await page.getByLabel('Job Title', { exact: true }).fill('Lead Recruiter')
  await page.getByLabel('Location', { exact: true }).fill('Montreal, QC')
  await page.getByPlaceholder(/Tell candidates about yourself/).fill('Hiring platform engineers.')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()

  await expect(page.getByText('Profile updated successfully.', { exact: true })).toBeVisible()
  await expect(page.getByText('Northstar Labs', { exact: true })).toBeVisible()
  await expect(page.getByText('Lead Recruiter', { exact: true })).toBeVisible()

  const candidateContext = await browser.newContext({ baseURL })
  try {
    const candidatePage = await candidateContext.newPage()
    await loginViaUi(candidatePage, candidate)
    await candidatePage.goto(`/jobs/${job.id}`)
    await candidatePage.getByRole('button', { name: 'View Recruiter Profile', exact: true }).click()
    const modal = candidatePage.getByRole('dialog', { name: /Claire Martin/ })
    await expect(modal).toBeVisible()
    await expect(modal.getByText('Northstar Labs', { exact: true })).toBeVisible()
    await expect(modal.getByText('Lead Recruiter', { exact: true })).toBeVisible()
    await expect(modal.getByText('Hiring platform engineers.', { exact: true })).toBeVisible()
  } finally {
    await candidateContext.close()
  }
})

test('candidate sees which recruiter updated their application status', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const candidate = await createUser(request)
  await json(await request.put(`${API}/profiles/me`, {
    headers: recruiter.headers,
    data: {
      first_name: 'Jordan',
      last_name: 'Lee',
      company_name: 'Summit Talent',
      job_title: 'Talent Partner',
    },
  }))
  const job = await createJob(request, recruiter, { company_name: 'Summit Talent' })
  const application = await createApplication(request, candidate, job)
  await json(await request.patch(`${API}/applications/${application.id}/status`, {
    headers: recruiter.headers,
    data: { status: 'Under Review' },
  }))

  await loginViaUi(page, candidate)
  const row = page.getByRole('listitem').filter({ hasText: job.title })
  await expect(row).toContainText('by Jordan Lee')
  await expect(row).toContainText('(Summit Talent)')
  await row.getByRole('button', { name: 'Jordan Lee', exact: true }).click()
  const modal = page.getByRole('dialog', { name: /Jordan Lee/ })
  await expect(modal).toBeVisible()
  await expect(modal.getByText('Talent Partner', { exact: true })).toBeVisible()
})

test('recruiter views detailed applicant information and sees postings ordered by recent applications', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const candidate = await createUser(request)
  await json(await request.put(`${API}/profiles/me`, {
    headers: candidate.headers,
    data: { first_name: 'Sam', last_name: 'Patel' },
  }))
  await json(await request.post(`${API}/profiles/me/links`, {
    headers: candidate.headers,
    data: { link_type: 'github', url: 'https://github.com/sampatel' },
  }))
  await json(await request.post(`${API}/profiles/me/languages`, {
    headers: candidate.headers,
    data: { language: 'French', fluency_level: 'Fluent' },
  }))
  await json(await request.post(`${API}/profiles/me/education`, {
    headers: candidate.headers,
    data: { institution: 'Concordia University', degree: 'B.CompSc', field_of_study: 'Software' },
  }))
  await json(await request.post(`${API}/profiles/me/experience`, {
    headers: candidate.headers,
    data: { company_name: 'Orbital Inc', job_title: 'Backend Intern', description: 'Built REST APIs' },
  }))
  const resume = await createResume(request, candidate)

  const suffix = randomUUID().slice(0, 8)
  const firstJob = await createJob(request, recruiter, { title: `Older Posting With App ${suffix}` })
  const secondJob = await createJob(request, recruiter, { title: `Newer Posting No App ${suffix}` })

  await json(await request.post(`${API}/jobs/${firstJob.id}/apply`, {
    headers: candidate.headers,
    data: { resume_id: resume.id },
  }))

  await loginViaUi(page, recruiter)
  const headings = page.locator('article h3')
  await expect(headings.first()).toHaveText(firstJob.title)
  await expect(headings.nth(1)).toHaveText(secondJob.title)

  const posting = postingCard(page, firstJob.title)
  await expect(posting).toContainText('1 applicant')
  await posting.getByRole('button', { name: 'View Applicants', exact: true }).click()
  await posting.getByRole('button', { name: 'View Details', exact: true }).click()

  const detailModal = page.getByRole('dialog', { name: /Sam Patel/ })
  await expect(detailModal).toBeVisible()
  await expect(detailModal.getByText('https://github.com/sampatel', { exact: false })).toBeVisible()
  await expect(detailModal.getByText('French — Fluent', { exact: true })).toBeVisible()
  await expect(detailModal.getByText('Backend Intern at Orbital Inc', { exact: true })).toBeVisible()
  await expect(detailModal.getByText('B.CompSc in Software', { exact: true })).toBeVisible()
  await expect(detailModal.getByText('Concordia University', { exact: true })).toBeVisible()
})
