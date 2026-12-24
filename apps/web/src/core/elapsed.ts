// Full skill labels switch to days at 24 hours. Compact chat ages keep
// hours through the first week. Both count completed calendar months.
// Clamp month-end anniversaries (e.g. January 31 → February 28).
export function elapsed(time: number, now: number, verbose = false) {
  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) return verbose ? 'just now' : 'Now'
  const format = (n: number, name: string, unit: string) =>
    verbose ? n + ' ' + name + (n === 1 ? '' : 's') + ' ago' : n + unit
  if (minutes < 60) return format(minutes, 'minute', 'min')
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  if (days < 7) {
    if (verbose && days >= 1) return format(days, 'day', 'd')
    return format(hours, 'hour', 'h')
  }
  const start = new Date(time)
  const end = new Date(now)
  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth()
  const day = start.getUTCDate()
  start.setUTCMonth(start.getUTCMonth() + months + 1, 0)
  start.setUTCDate(Math.min(day, start.getUTCDate()))
  if (start.getTime() > now) months--
  if (months < 1) return format(Math.floor(days / 7), 'week', 'w')
  if (months < 12) return format(months, 'month', 'mo')
  return format(Math.floor(months / 12), 'year', 'y')
}

const hours = new Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'})
const monthDay = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric'})
const yearMonthDay = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', year:'numeric'})

const weekday = new Intl.DateTimeFormat(undefined, {weekday:'short'})
const numericDate = new Intl.DateTimeFormat('en-US', {month:'numeric', day:'numeric', year:'2-digit'})
const messageDate = new Intl.DateTimeFormat('en-US', {month:'2-digit', day:'2-digit', year:'2-digit'})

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

function messageStamp(sent:number, {today,tomorrow,yesterday}:ReturnType<typeof relayCalendar>) {
  const relative = sent >= today && sent < tomorrow ? 'Today'
    : sent >= yesterday && sent < today ? 'Yesterday' : ''
  const time = hours.format(sent)
  const date = relative || messageDate.format(sent)
  const prefix = date + (relative ? ' at' : ',')
  return {time,relative,date,prefix,detail:prefix + ' ' + time}
}

export function relayListClock(now:number) {
  const calendar = relayCalendar(now)
  return (sent:Date) => {
    const value = sent.getTime()
    if (!Number.isFinite(value)) return {compact:'',hover:'',detail:''}
    const {time,relative,date,detail} = messageStamp(value,calendar)
    if (relative === 'Today') return {compact:time,hover:time,detail}
    const compact = (value >= calendar.start && value < calendar.end ? weekday : numericDate).format(value)
    return {compact,hover:date,detail}
  }
}

// The centered label and inline date share the same local day boundary.
export function relayClock(now:number) {
  const calendar = relayCalendar(now)
  const year = new Date(now).getFullYear()
  return (sent:string) => {
    const value = Date.parse(sent)
    if (!Number.isFinite(value)) return {time:'',day:'',prefix:'',detail:''}
    const {time,relative,prefix,detail} = messageStamp(value,calendar)
    const day = relative || (new Date(value).getFullYear() === year ? monthDay : yearMonthDay).format(value)
    return {time,day,prefix,detail}
  }
}
