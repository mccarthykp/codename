import type { Snapshot } from '../src/design/composition/ModulePreview'
import rows from './suppliers.sample.json'

// Shared with the Go contract tests. Spend is USD cents. Each supplier has
// equal weight and the sample's on-time ratios are accurate to a basis point.
const count = rows.length
const spend = rows.reduce((sum, row) => sum + row.totalSpend, 0)
const days = rows.reduce((sum, row) => sum + row.leadTime, 0)
const onTime = rows.reduce((sum, row) => sum + Math.round(row.onTimeRate * 10000), 0)

export const samples = {
  'suppliers.totalSpend': {kind:'metric', value:spend},
  'suppliers.averageLeadTime': {kind:'metric', value:days / count},
  'suppliers.onTimeRate': {kind:'metric', value:onTime / (10000 * count)},
  'suppliers.performance': {kind:'table', rows},
  'purchases.summary': {kind:'record', record:{
    id:'42', reference:'PO-1042', supplier:'Tandem Metals', material:'6061-T6 aluminum sheet',
    quantity:20, total:476800, status:'Approved',
  }},
  'purchases.history': {kind:'activity', events:[
    {id:'1', title:'Purchase requested', actor:'Sam Ellis', when:'2026-10-16T15:10:00Z'},
    {id:'2', title:'Budget approved', actor:'Lee Gordon', when:'2026-10-17T18:45:00Z'},
  ]},
} satisfies Required<Snapshot>
