import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createResume, createUser, loginViaUi, resumeFile } from './helpers.js'

test('candidate updates their profile and uploads a PDF resume', async ({ page, request }) => {
  await loginViaUi(page, await createUser(request))
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('First Name', { exact: true }).fill('E2E')
  await page.getByLabel('Last Name', { exact: true }).fill('Candidate')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByText('Profile updated successfully.', { exact: true })).toBeVisible()

  const file = resumeFile('e2e-resume.pdf')
  await page.getByLabel('Upload a resume (PDF, up to 5MB)', { exact: true }).setInputFiles(file)
  await page.getByRole('button', { name: 'Upload resume', exact: true }).click()
  await expect(page.getByText(`"${file.name}" uploaded successfully.`, { exact: true })).toBeVisible()
  await page.reload()
  for (const value of ['E2E', 'Candidate', file.name]) {
    await expect(page.getByText(value, { exact: true })).toBeVisible()
  }
})

const profileDetails = [
  {
    name: 'link',
    section: 'Professional Links',
    shown: 'https://example.com/portfolio',
    fields: { 'https://...': 'https://example.com/portfolio' },
    choice: 'Personal Website',
  },
  {
    name: 'language',
    section: 'Languages',
    shown: 'Spanish — Fluent',
    fields: { 'e.g. English': 'Spanish' },
    choice: 'Fluent',
  },
  {
    name: 'education',
    section: 'Education & Diplomas',
    shown: 'Diploma in Web Development',
    fields: {
      Institution: 'Example College',
      'Degree / Diploma': 'Diploma',
      'Field of study (optional)': 'Web Development',
    },
    dates: ['2020-09-01', '2022-06-01'],
  },
  {
    name: 'experience',
    section: 'Work Experience',
    shown: 'Web Developer at Example Studio',
    fields: { 'Job Title': 'Web Developer', 'Company Name': 'Example Studio' },
  },
]

for (const detail of profileDetails) {
  test(`candidate can add and remove saved profile ${detail.name}`, async ({ page, request }) => {
    await loginViaUi(page, await createUser(request))

    // The four sections use the same '+ Add' and 'Remove' text.
    const section = page.getByRole('heading', { name: detail.section, exact: true }).locator('../..')
    const add = section.getByRole('button', { name: '+ Add', exact: true })
    await add.click()
    if (detail.choice) {
      await section.getByRole('combobox').selectOption({ label: detail.choice })
    }
    for (const [placeholder, value] of Object.entries(detail.fields)) {
      await section.getByPlaceholder(placeholder, { exact: true }).fill(value)
    }
    if (detail.dates) {
      const dates = section.locator('input[type="date"]')
      await dates.nth(0).fill(detail.dates[0])
      await dates.nth(1).fill(detail.dates[1])
    }
    await section.getByRole('button', { name: `Add ${detail.name}`, exact: false }).click()

    const entry = section.getByRole('listitem').filter({ hasText: detail.shown })
    await expect(entry).toBeVisible()
    await page.reload()
    await expect(entry).toBeVisible()
    await entry.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(entry).toHaveCount(0)
    await page.reload()
    await expect(add).toBeVisible()
    await expect(entry).toHaveCount(0)
  })
}

test('candidate can download a resume, change the default, and delete it', async ({ page, request }) => {
  const candidate = await createUser(request)
  const original = await createResume(request, candidate)
  await loginViaUi(page, candidate)

  const file = resumeFile('portfolio-resume.pdf')
  await page.getByLabel('Upload a resume (PDF, up to 5MB)', { exact: true }).setInputFiles(file)
  await page.getByRole('button', { name: 'Upload resume', exact: true }).click()

  const resumeRow = (name) => page.getByRole('listitem').filter({
    has: page.getByText(name, { exact: true }),
  })
  const originalRow = resumeRow(original.file_name)
  const updatedRow = resumeRow(file.name)
  await expect(originalRow.getByText('Default', { exact: true })).toBeVisible()
  await updatedRow.getByRole('button', { name: 'Set default', exact: true }).click()
  await expect(updatedRow.getByText('Default', { exact: true })).toBeVisible()
  await page.reload()
  await expect(updatedRow.getByText('Default', { exact: true })).toBeVisible()
  await expect(originalRow.getByRole('button', { name: 'Set default', exact: true })).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    updatedRow.getByRole('button', { name: 'Download', exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toBe(file.name)
  expect(await readFile(await download.path())).toEqual(file.buffer)

  const confirmation = page.waitForEvent('dialog').then(async (dialog) => {
    expect(dialog.message()).toContain(file.name)
    await dialog.accept()
  })
  await Promise.all([
    confirmation,
    updatedRow.getByRole('button', { name: 'Delete', exact: true }).click(),
  ])
  await expect(updatedRow).toHaveCount(0)
  await page.reload()
  await expect(originalRow.getByText('Default', { exact: true })).toBeVisible()
  await expect(updatedRow).toHaveCount(0)
})
