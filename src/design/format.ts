export { money, formatMoney } from '../shell/money'

const quantity = new Intl.NumberFormat('en-US')
const percent = new Intl.NumberFormat('en-US', {style: 'percent', maximumFractionDigits: 1})
const dateStyle = {month:'short', day:'numeric', year:'numeric'} as const
const localDate = new Intl.DateTimeFormat('en-US', dateStyle)
const reportDate = new Intl.DateTimeFormat('en-US', {...dateStyle, timeZone:'UTC'})

export const formatQuantity = (value: number) => quantity.format(value)
export const formatPercentage = (ratio: number) => percent.format(ratio)
// Event times follow the viewer. Calendar dates on financial reports never shift a day.
export const formatEventDay = (value: string) => localDate.format(new Date(value))
export const formatReportDay = (value: string) => reportDate.format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value))
