const currency = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'})
const dollars = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0})

export function formatMoney(cents: number, exact = false) {
  return (exact ? currency : dollars).format(cents / 100)
}

// Debt balances are stored as positive amounts. Preserve their displayed sign.
export function money(cents: number, exact = false, kind?: 'debt') {
  const loss = kind === 'debt' || cents < 0
  return <span className={loss ? 'money money-loss' : 'money'}>{formatMoney(cents, exact)}</span>
}

// Model limits use micro-USD. Spend can include fractional micro-dollars.
const allowance = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6})
const usage = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:9})
export const formatAllowance = (micro:number) => allowance.format(micro / 1_000_000)
export const modelCost = (nano:number) => <span className="money">{usage.format(nano / 1_000_000_000)}</span>
