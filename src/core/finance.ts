import { requirePermission } from './access.js'
import type { DemoState } from './types.js'

const asOf = '2026-12-09'
const currentAssetsCents = 63_850_000
const currentLiabilitiesCents = 37_100_000

// Closed months; the sample balance sheet and ledger are a fixed reporting snapshot.
const revenueByMonth = [
  { month: 'Jun', amountCents: 20_420_000 },
  { month: 'Jul', amountCents: 21_860_000 },
  { month: 'Aug', amountCents: 20_980_000 },
  { month: 'Sep', amountCents: 23_210_000 },
  { month: 'Oct', amountCents: 24_670_000 },
  { month: 'Nov', amountCents: 25_680_000 },
]
const invoices = [
  { id: 'INV-2408', customer: 'Whitlock Fabrication', due: '2026-12-02', amountCents: 2_485_000 },
  { id: 'INV-2412', customer: 'Lakefront Assembly', due: '2026-12-15', amountCents: 4_125_000 },
  { id: 'INV-2417', customer: 'Trestle Machine Co.', due: '2026-12-23', amountCents: 1_890_000 },
]
const lenders = [
  { id: 'foundry-bank', name: 'Foundry Commercial Bank', contact: 'Jamie Vale', email: 'j.vale@foundry-bank.example',
    balanceCents: 17_500_000, limitCents: 35_000_000, aprBps: 625,
    terms: 'Interest monthly on the 15th. Principal may be repaid at any time.', nextDue: '2026-12-15', facility: 'Revolving credit line' },
  { id: 'meridian-capital', name: 'Meridian Works Capital', contact: 'Riley Shaw', email: 'r.shaw@meridian-works.example',
    balanceCents: 9_600_000, limitCents: 12_000_000, aprBps: 710,
    terms: 'Monthly principal and interest on the 1st. Draws require equipment documentation.', nextDue: '2027-01-01', facility: 'Equipment credit line' },
]

export function getFinance(state: DemoState, userId: string, now = Date.now()) {
  requirePermission(state, userId, 'finance', now)
  return {
    asOf, currentAssetsCents, currentLiabilitiesCents,
    workingCapitalCents: currentAssetsCents - currentLiabilitiesCents,
    revenueCents: revenueByMonth.reduce((total, row) => total + row.amountCents, 0),
    revenueByMonth, invoices, lenders, financing: state.financing,
  }
}
