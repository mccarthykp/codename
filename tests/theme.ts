import { openPreferences } from './settings'
import { expect, type Page } from '@playwright/test'

export async function selectTheme(page: Page, theme: 'light' | 'dark' | 'system') {
  await openPreferences(page)
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Appearance' }).click()
  await settings.getByLabel('Theme').selectOption(theme)
  await settings.getByRole('button', { name: 'Close settings' }).click()
  await expect(settings).toHaveCount(0)
}
