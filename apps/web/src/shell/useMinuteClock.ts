import { useEffect, useState } from 'react'

export function useMinuteClock(active = true) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    // Align with local midnight even when a conversation opens at 23:59:59.
    let timer:number
    function tick() {
      const time = Date.now()
      setNow(previous => Math.floor(previous / 60000) === Math.floor(time / 60000) ? previous : time)
      timer = window.setTimeout(tick, 60000 - time % 60000)
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [active])
  return now
}
