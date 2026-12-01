import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { createUser, loginViaUi, PASSWORD } from './helpers.js'

test('signup validates confirmation, creates an account, logs in and logs out', async ({ page }) => {
  const email = `browser-${randomUUID()}@example.com`
  await page.goto('/signup')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.locator('input[type="password"]').first().fill(PASSWORD)
  const confirmation = page.getByLabel('Confirm password', { exact: true })
  await confirmation.fill('Different123!')
  const submit = page.getByRole('button', { name: 'Sign up', exact: true })
  await submit.click()
  await expect(page.getByText('Passwords do not match.', { exact: true })).toBeVisible()
  await confirmation.fill(PASSWORD)
  await submit.click()
  await expect(page).toHaveURL('/login')
  await expect(page.getByText('Account created! You can now log in.', { exact: true })).toBeVisible()

  await loginViaUi(page, { email })
  await page.getByRole('button', { name: 'Log out', exact: true }).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/dashboard')
  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('heading', { name: 'Log in', exact: true })).toBeVisible()
})

test('invalid credentials stay on login with feedback', async ({ page, request }) => {
  const user = await createUser(request)
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill('WrongPass123!')
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page.getByText(/incorrect|invalid/i)).toBeVisible()
  await expect(page).toHaveURL('/login')
})

test('candidate navigation supports interview, analytics and browser back', async ({ page, request }) => {
  await loginViaUi(page, await createUser(request))
  await page.getByRole('link', { name: 'AI Interview Prep', exact: true }).click()
  await expect(page).toHaveURL('/interview')
  await expect(page.getByRole('heading', { name: 'Interview Prep', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await page.getByRole('button', { name: 'View analytics', exact: true }).click()
  await expect(page).toHaveURL('/analytics')
  await page.goBack()
  await expect(page).toHaveURL('/dashboard')
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
})

test('recruiters cannot open candidate-only routes', async ({ page, request }) => {
  await loginViaUi(page, await createUser(request, { isRecruiter: true }))
  await expect(page.getByRole('link', { name: 'AI Interview Prep' })).toHaveCount(0)
  for (const path of ['/interview', '/analytics']) {
    await page.goto(path)
    await expect(page).toHaveURL('/dashboard')
    await expect(page.getByRole('heading', { name: 'Recruiter Dashboard', exact: true })).toBeVisible()
  }
})

test('candidate opening the legacy recruiter URL sees the candidate dashboard', async ({ page, request }) => {
  await loginViaUi(page, await createUser(request))
  await page.goto('/recruiter/dashboard')
  await expect(page).toHaveURL('/dashboard')
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
})
