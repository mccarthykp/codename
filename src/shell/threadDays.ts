const fraction = (value:number) => Math.max(0,Math.min(1,value))

// Only the dates in the scrollport need measuring, even for long conversations.
// CSS owns the sticky position. Only the surface and opacity change on scroll.
export function watchThreadDays(log:HTMLElement) {
  const history = log.querySelector<HTMLElement>('.thread-history')!
  const item = history.querySelector('.thread-item[data-open=true]')
  const branch = item?.querySelector('.inline-replies')
  const parentDay = item?.parentElement
  const resume = item?.nextElementSibling
  const inView = new Set<HTMLElement>()

  function update() {
    // Measure relative to the history so the mobile arrival transform cancels out.
    const scroll = log.scrollTop
    const top = history.getBoundingClientRect().top + scroll
    const replies = branch?.getBoundingClientRect()
    const frames = Array.from(inView, row => {
      const group = row.parentElement!.getBoundingClientRect()
      const height = row.getBoundingClientRect().height
      const pinned = scroll > 0 && group.top < top
      if (!pinned || !height) return {row,pinned,opacity:1}

      // Fade the whole label before the last message pushes it off the top.
      const edge = top + height
      let opacity = fraction((group.bottom - edge) / height)
      if (replies && row.parentElement === parentDay) {
        // Expanded replies have inline dates. Resume only for more messages on this day.
        const before = fraction((replies.top - edge) / height)
        const after = resume ? fraction((edge - replies.bottom) / height) : 0
        opacity = Math.min(opacity,Math.max(before,after))
      }
      return {row,pinned,opacity}
    })

    for (const {row,pinned,opacity} of frames) {
      row.toggleAttribute('data-pinned',pinned)
      row.style.opacity = opacity < 1 ? String(opacity) : ''
    }
  }

  const dates = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const row = entry.target as HTMLElement
      if (entry.isIntersecting) inView.add(row)
      else inView.delete(row)
    }
    update()
  }, {root:log})
  for (const row of history.querySelectorAll('.thread-day')) dates.observe(row)
  const resize = new ResizeObserver(update)
  resize.observe(log)
  resize.observe(history)
  log.addEventListener('scroll',update)
  return () => {
    dates.disconnect()
    resize.disconnect()
    log.removeEventListener('scroll',update)
  }
}
