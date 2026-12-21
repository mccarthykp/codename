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

const hours = new Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'})
const monthDay = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric'})
const yearMonthDay = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', year:'numeric'})

const weekdayName = new Intl.DateTimeFormat(undefined, {weekday:'long'})
const weekday = new Intl.DateTimeFormat(undefined, {weekday:'short'})
const numericDate = new Intl.DateTimeFormat('en-US', {month:'numeric', day:'numeric', year:'2-digit'})

// The sidebar and chat timestamps share local calendar boundaries, including DST.
function relayCalendar(now:number) {
  const day = new Date(now)
  const today = day.setHours(0, 0, 0, 0)
  const tomorrow = day.setDate(day.getDate() + 1)
  day.setTime(today)
  const start = day.setDate(day.getDate() - day.getDay())
  const end = day.setDate(day.getDate() + 7)
  day.setTime(today)
  const yesterday = day.setDate(day.getDate() - 1)
  return {today,tomorrow,start,end,yesterday}
}

export function relayListClock(now:number) {
  const {today,tomorrow,start,end} = relayCalendar(now)
  return (sent:Date) => {
    const time = sent.getTime()
    if (time >= today && time < tomorrow) return hours.format(sent)
    return (time >= start && time < end ? weekday : numericDate).format(sent)
  }
}

export function relayChatClock(now:number) {
  const {today,tomorrow,start,end,yesterday} = relayCalendar(now)
  return (time:number) => {
    if (!Number.isFinite(time)) return {clock:'',date:''}
    const date = time >= today && time < tomorrow ? 'Today'
      : time >= yesterday && time < today ? 'Yesterday'
      : time >= start && time < end ? weekdayName.format(time) : numericDate.format(time)
    return {clock:hours.format(time),date}
  }
}

// Use local calendar boundaries, including short and long days around DST.
// The conversation shares these cutoffs and its clock across every message.
export function relayClock(now:number) {
  const day = new Date(now)
  const today = day.setHours(0, 0, 0, 0)
  const year = day.getFullYear()
  const yesterday = day.setDate(day.getDate() - 1)
  return (sent:string | number, dateOnly = false) => {
    const time = typeof sent === 'number' ? sent : Date.parse(sent)
    if (!Number.isFinite(time)) return ''
    if (dateOnly) {
      if (time >= today) return 'Today'
      if (time >= yesterday) return 'Yesterday'
      return (new Date(time).getFullYear() === year ? monthDay : yearMonthDay).format(time)
    }
    if (time >= today) return (now - time < 15 * 60000 ? '' : 'Today at ') + hours.format(time)
    if (time >= yesterday) return 'Yesterday at ' + hours.format(time)
    if (new Date(time).getFullYear() !== year) return yearMonthDay.format(time)
    return monthDay.format(time) + ' at ' + hours.format(time)
  }
}
