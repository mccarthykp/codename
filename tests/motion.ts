import type { Locator } from '@playwright/test'

// Observe the browser's actual keyframes before dispatching input. A fast animation
// may have already finished by the time the test process receives the input result.
export async function observeMotion(element: Locator, property: string) {
  await element.evaluate((node, property) => {
    node.removeAttribute('data-motion-started')
    node.removeAttribute('data-motion-finished')
    const deadline = performance.now() + 3000
    function sample() {
      const animation = node.getAnimations().find(a => a.effect instanceof KeyframeEffect &&
        a.effect.getKeyframes().some(frame => property in frame))
      if (animation) {
        node.setAttribute('data-motion-started', property)
        animation.finished.then(() => node.setAttribute('data-motion-finished', property), () => {})
      } else if (performance.now() < deadline) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }, property)
}
