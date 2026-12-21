import { expect, type Locator } from '@playwright/test'

export async function checkPillPadding(pills: Locator) {
  await expect(pills.first()).toBeVisible()
  const failures = await pills.evaluateAll(elements => elements.flatMap(el => {
    const style = getComputedStyle(el)
    const [top, right, bottom, left] = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(parseFloat)
    return top > 0 && top === bottom && left === right && Math.abs(left - 2 * top) < .05
      ? [] : [{label:el.textContent, padding:style.padding}]
  }))
  expect(failures).toEqual([])
}
