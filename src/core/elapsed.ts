// Use elapsed hours through the first week, then calendar months and years.
// Clamp month-end anniversaries (e.g. January 31 → February 28).
export function elapsed(time: number, now: number, verbose = false) {
  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) return verbose ? 'just now' : 'Now'
  const format = (n: number, name: string, unit: string) =>
    verbose ? n + ' ' + name + (n === 1 ? '' : 's') + ' ago' : n + unit
  if (minutes < 60) return format(minutes, 'minute', 'min')
  const hours = Math.floor(minutes / 60)
  if (hours < 168) return format(hours, 'hour', 'h')
  const start = new Date(time)
  const end = new Date(now)
  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth()
  const day = start.getUTCDate()
  start.setUTCMonth(start.getUTCMonth() + months + 1, 0)
  start.setUTCDate(Math.min(day, start.getUTCDate()))
  if (start.getTime() > now) months--
  if (months < 1) return format(Math.floor(hours / 168), 'week', 'w')
  if (months < 12) return format(months, 'month', 'mo')
  return format(Math.floor(months / 12), 'year', 'y')
}
