import { expect, test } from '@playwright/test'
import {
  API, createApplication, createJob, createUser, json, loginViaUi, notificationBell,
  notificationRow, notifications,
} from './helpers.js'

test('candidate can mark notifications read and delete one across reloads', async ({ page, request }) => {
  const candidate = await createUser(request)
  const recruiter = await createUser(request, { isRecruiter: true })
  const job = await createJob(request, recruiter)
  const application = await createApplication(request, candidate, job)
  for (const status of ['Under Review', 'Interview']) {
    await json(await request.patch(`${API}/applications/${application.id}/status`, {
      headers: recruiter.headers,
      data: { status },
    }))
  }

  await loginViaUi(page, candidate)
  await expect(notificationBell(page)).toHaveAccessibleName('Notifications (2 unread)')
  await notificationBell(page).click()
  const invitation = notificationRow(page, `Interview Invitation: ${job.title}`)
  const update = notificationRow(page, `Application Update: ${job.title}`)
  const markRead = invitation.getByRole('button', { name: 'Mark as read', exact: true })
  const markAll = page.getByRole('button', { name: 'Mark all as read', exact: true })
  await markRead.click()
  await expect(notificationBell(page)).toHaveAccessibleName('Notifications (1 unread)')
  await expect(markRead).toHaveCount(0)
  await markAll.click()
  await expect(markAll).toBeDisabled()
  await expect(notificationBell(page)).toHaveAccessibleName('Notifications (0 unread)')
  await expect.poll(() => notifications(request, candidate)).toMatchObject({
    unread_count: 0,
    total_count: 2,
  })

  await invitation.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(invitation).toHaveCount(0)
  await expect(update).toBeVisible()
  await expect.poll(() => notifications(request, candidate)).toMatchObject({
    unread_count: 0,
    total_count: 1,
  })
  await page.reload()
  await notificationBell(page).click()
  await expect(update).toBeVisible()
  await expect(update.getByRole('button', { name: 'Mark as read', exact: true })).toHaveCount(0)
  await expect(invitation).toHaveCount(0)
  await expect(markAll).toBeDisabled()
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).click()
  await expect(markAll).toBeHidden()
})

test('recruiter receives a new-application notification for the correct application', async ({ page, request }) => {
  const recruiter = await createUser(request, { isRecruiter: true })
  const candidate = await createUser(request)
  const job = await createJob(request, recruiter)
  const application = await createApplication(request, candidate, job)
  const title = `New Application: ${job.title}`
  const data = await notifications(request, recruiter)
  expect(data.notifications).toEqual(expect.arrayContaining([
    expect.objectContaining({ title, reference_id: application.id, reference_type: 'application' }),
  ]))

  await loginViaUi(page, recruiter)
  await expect(notificationBell(page)).toHaveAccessibleName('Notifications (1 unread)')
  await notificationBell(page).click()
  const row = notificationRow(page, title)
  await expect(row).toContainText(`A new candidate has submitted an application for '${job.title}'.`)
  await row.getByRole('button', { name: 'Mark as read', exact: true }).click()
  await expect(notificationBell(page)).toHaveAccessibleName('Notifications (0 unread)')
})
