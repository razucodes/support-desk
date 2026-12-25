import { type Page, expect, test } from '@playwright/test'

async function signIn(page: Page, account: 'IT agent' | 'Staff member') {
  await page.goto('/login')
  await page.getByRole('button', { name: `Fill in ${account}` }).click()
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
}

test('staff raise a ticket, an agent works it, and staff see the resolution but not the internal note', async ({ page }, info) => {
  const title = `Outlook won't open (${info.project.name} ${Date.now()})`

  // A staff member raises a ticket.
  await signIn(page, 'Staff member')
  await page.getByRole('link', { name: 'Raise a ticket' }).click()
  await page.getByLabel('What’s the problem?').fill(title)
  await page.getByLabel('Details').fill('It closes straight away with no error.')
  await page.getByLabel(/^High/).check()
  await page.getByRole('button', { name: 'Raise ticket' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(title)
  await expect(page.getByText('Due in 8 h')).toBeVisible()
  const url = page.url()
  await signOut(page)

  // An agent finds it in the queue, takes it, adds a private note and resolves it.
  await signIn(page, 'IT agent')
  await page.getByRole('searchbox').fill(title.slice(0, 18))
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByRole('link', { name: new RegExp(title.replace(/[()]/g, '\\$&')) }).click()
  await page.getByRole('button', { name: 'Assign to me' }).click()
  await expect(page.getByText('Assigned to Alex Agent', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Start work' }).click()
  await expect(page.locator('.badge.status-in_progress')).toBeVisible()

  await page.getByLabel('Reply or note').fill('Probably a corrupt add-in. Check the profile first.')
  await page.getByLabel('Internal note (only agents can see it)').check()
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.getByText('Internal note', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Resolve' }).click()
  await page.getByLabel('Resolution (the requester will see this)').fill('Disabled the broken add-in. Outlook opens now.')
  await page.getByRole('button', { name: 'Resolve' }).click()
  await expect(page.locator('.badge.status-resolved')).toBeVisible()
  await signOut(page)

  // The requester sees the resolution, but not the agents' note.
  await signIn(page, 'Staff member')
  await page.goto(url)
  await expect(page.getByText('Disabled the broken add-in. Outlook opens now.')).toBeVisible()
  await expect(page.getByText('Probably a corrupt add-in')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Resolve' })).toHaveCount(0)
})

test('signed-out visitors are sent to sign in, and a wrong password is explained', async ({ page }) => {
  await page.goto('/tickets/1')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email').fill('staff@demo.test')
  await page.getByLabel('Password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password')
})
