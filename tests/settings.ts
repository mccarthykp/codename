import { expect, type Locator, type Page } from '@playwright/test'

async function openAccountMenu(page: Page) {
  await expect(page.locator('.rail-profile')).toBeAttached()
  const drawer = page.getByRole('button', {name: 'Open navigation', expanded: false})
  if (await drawer.isVisible()) await drawer.click()
  await page.getByRole('button', {name: /^Settings, currently /}).click()
}

export async function openSettings(page: Page) {
  await openAccountMenu(page)
  await page.getByRole('menuitem', {name: 'Settings', exact: true}).click()
  await expect(page.getByRole('navigation', {name: 'Settings sections'})).toBeVisible()
}

export async function openUserSwitcher(page: Page) {
  await openAccountMenu(page)
  await page.getByRole('menuitem', {name: 'Switch user'}).click()
  const menu = page.getByRole('menu', {name: 'Switch user'})
  await expect(menu).toBeVisible()
  return menu
}

export async function switchUser(page: Page, name: string | RegExp) {
  const menu = await openUserSwitcher(page)
  await menu.getByRole('menuitemradio', {name}).click()
  await expect(menu).toHaveCount(0)
}

// Wait for the panel to finish expanding before scrolling its switches and
// buttons into view. The child controls themselves can look stable while clipped.
export async function waitForDisclosure(content: Locator) {
  const panel = content.locator('..')
  await expect.poll(() => panel.evaluate(node => [node.style.height, node.getAnimations().length])).toEqual(['', 0])
  return panel
}

export async function openMemberPermissions(page: Page, name: string) {
  const toggle = page.getByRole('button', {name:'Edit permissions for ' + name, exact:true})
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
  return waitForDisclosure(page.getByRole('form', {name:'Permissions for ' + name, exact:true}))
}

export async function openRolePermissions(page: Page, name: string) {
  const toggle = page.getByRole('button', {name:'Edit permissions for ' + name, exact:true})
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
  return waitForDisclosure(page.getByRole('form', {name:'Edit role ' + name, exact:true}))
}

export async function openUsers(page: Page) {
  await openSettings(page)
  await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'Users', exact: true}).click()
}
