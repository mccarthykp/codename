import type { Page } from '@playwright/test'
import axe from 'axe-core'

export async function accessibilityIssues(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  if (!await page.evaluate(() => 'axe' in window)) await page.addScriptTag({content:axe.source})
  return page.evaluate(async () => {
    const {axe:scanner} = window as Window & {axe?:typeof axe}
    if (!scanner) throw new Error('The accessibility scanner did not load.')
    const result = await scanner.run(document, {
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']},
      resultTypes:['violations'],
    })
    return result.violations.map(v => v.id + ' ' + v.nodes.map(node => node.target.join(' ')).join(', '))
  })
}
