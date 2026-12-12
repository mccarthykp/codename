import type { Page } from '@playwright/test'

export async function openPreferences(page: Page) {
  await page.getByRole('button', {name: /^Settings, currently /}).click()
  await page.getByRole('menuitem', {name: /^Preferences/}).click()
  // On phones, return from General to the settings list.
  const back = page.getByRole('dialog').getByRole('button', {name: 'Settings', exact: true})
  if (await back.isVisible()) await back.click()
}

export async function openWorkspaceSettings(page: Page) {
  await page.getByRole('button', {name: /^Settings, currently /}).click()
  await page.getByRole('menuitem', {name: 'Workspace settings'}).click()
}
