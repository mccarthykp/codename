import type { Locator } from '@playwright/test'

export function searchHits(container:Locator, name:'relay-match'|'relay-current' = 'relay-match') {
  return container.evaluate((node,name) => {
    const bounds = node.getBoundingClientRect()
    const hits = []
    for (const range of CSS.highlights.get(name) ?? []) {
      if (!(range instanceof Range) || !node.contains(range.startContainer)) continue
      const rect = range.getBoundingClientRect()
      const style = getComputedStyle(range.startContainer.parentElement!, '::highlight(' + name + ')')
      hits.push({text:range.toString(), visible:rect.bottom > bounds.top && rect.top < bounds.bottom,
        background:style.backgroundColor, decoration:style.textDecorationLine,
        outline:style.outlineStyle, shadow:style.boxShadow})
    }
    return hits
  },name)
}

// A fixed line height alone can hide a change in kerning or a split ligature.
export function characterPositions(label:Locator) {
  return label.evaluate(node => {
    const walker = document.createTreeWalker(node,NodeFilter.SHOW_TEXT)
    const range = new Range()
    const positions = []
    for (let part = walker.nextNode(); part; part = walker.nextNode()) {
      for (let i = 0; i < part.textContent!.length; i++) {
        range.setStart(part,i)
        range.setEnd(part,i+1)
        const box = range.getBoundingClientRect()
        positions.push([box.left,box.top])
      }
    }
    return positions
  })
}
