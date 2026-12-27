import type { Locator } from '@playwright/test'

// Observe the browser's actual keyframes before dispatching input. A fast animation
// may have already finished by the time the test process receives the input result.
export async function observeMotion(element: Locator, property: string) {
  await element.evaluate((node, property) => {
    node.removeAttribute('data-motion-started')
    node.removeAttribute('data-motion-finished')
    const deadline = performance.now() + 3000
    // A short effect can finish before WebKit delivers its next frame.
    // Watch class and style changes as well as row reorders, which move
    // a child without changing attributes. Only a matching animation counts.
    const changes = new MutationObserver(sample)
    for (let target: Element | null = node; target; target = target.parentElement) {
      changes.observe(target, {attributes:true, childList:true, attributeFilter:['class','style','aria-hidden','hidden']})
    }
    let frame = requestAnimationFrame(sample)
    function sample() {
      cancelAnimationFrame(frame)
      const animation = node.getAnimations().find(a => a.effect instanceof KeyframeEffect &&
        a.effect.getKeyframes().some(frame => property in frame))
      if (animation) {
        changes.disconnect()
        node.setAttribute('data-motion-started', property)
        animation.finished.then(() => node.setAttribute('data-motion-finished', property), () => {})
      } else if (performance.now() < deadline) {
        frame = requestAnimationFrame(sample)
      } else changes.disconnect()
    }
  }, property)
}
