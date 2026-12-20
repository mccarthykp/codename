import { expect, type Page } from '@playwright/test'

export async function openPreferences(page: Page) {
  await page.getByRole('button', {name: /^Settings, currently /}).click()
  await page.getByRole('menuitem', {name: /^Preferences/}).click()
  await expect(page.locator('dialog[open] #settings-sections')).toBeAttached()
  // On phones, return from General to the settings list.
  const back = page.getByRole('dialog').getByRole('button', {name: 'Settings', exact: true})
  if (await back.isVisible()) await back.click()
}

// Wait for the panel to finish expanding before scrolling its switches and
// buttons into view. The child controls themselves can look stable while clipped.
export async function openMemberPermissions(page: Page, name: string) {
  const toggle = page.getByRole('button', {name:'Edit permissions for ' + name, exact:true})
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
  const panel = page.getByRole('form', {name:'Permissions for ' + name, exact:true}).locator('..')
  await expect.poll(() => panel.evaluate(node => [node.style.height, node.getAnimations().length])).toEqual(['', 0])
  return panel
}

export async function openWorkspaceSettings(page: Page) {
  await page.getByRole('button', {name: /^Settings, currently /}).click()
  await page.getByRole('menuitem', {name: 'Workspace settings'}).click()
}
