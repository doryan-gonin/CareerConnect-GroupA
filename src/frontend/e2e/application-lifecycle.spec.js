import { expect, test } from '@playwright/test'
import {
  createApplication, createJob, createUser, loginViaUi, notificationBell, notificationRow,
} from './helpers.js'

test('recruiter status changes reach the candidate and trigger an interview invitation', async ({
  page, browser, baseURL, request,
}) => {
  const candidate = await createUser(request)
  const recruiter = await createUser(request, { isRecruiter: true })
  const job = await createJob(request, recruiter)
  await createApplication(request, candidate, job)

  await loginViaUi(page, candidate)
  const application = page.getByRole('listitem').filter({ hasText: job.title })
  await expect(application.getByText('Applied', { exact: true })).toBeVisible()

  const recruiterContext = await browser.newContext({ baseURL })
  try {
    const recruiterPage = await recruiterContext.newPage()
    await loginViaUi(recruiterPage, recruiter)
    const posting = recruiterPage.getByRole('article').filter({
      has: recruiterPage.getByRole('heading', { name: job.title, exact: true }),
    })
    await posting.getByRole('button', { name: 'View Applicants', exact: true }).click()
    const statusSelect = posting.getByLabel('Application Status', { exact: true })
    await expect(statusSelect).toHaveValue('Applied')

    for (const status of ['Under Review', 'Interview', 'Offered']) {
      await statusSelect.selectOption(status)
      await expect(posting.getByRole('status')).toContainText(`Status: ${status}`)
      await page.reload()
      await expect(application.getByText(status, { exact: true })).toBeVisible()

      if (status === 'Interview') {
        await notificationBell(page).click()
        const invitation = notificationRow(page, `Interview Invitation: ${job.title}`)
        await expect(invitation).toContainText(`invited for an interview for the ${job.title}`)
        await expect(invitation.getByRole('button', { name: 'Mark as read', exact: true })).toBeVisible()
        await notificationBell(page).click()
      }
    }
  } finally {
    await recruiterContext.close()
  }
})
