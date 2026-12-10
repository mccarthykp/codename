import type { Material, Quote, Supplier } from './types.js'

// Only supplier identities and office locations are factual. Every offer is illustrative.
export const suppliers: Supplier[] = [
  { id: 'nox', name: 'NOX Metals', location: 'Ferndale, MI', website: 'https://noxmetals.com/about' },
  { id: 'alro', name: 'Alro Steel', location: 'Jackson, MI', website: 'https://www.alro.com/locations/location.aspx?loc=KI' },
  { id: 'ryerson', name: 'Ryerson', location: 'Chicago, IL', website: 'https://www.ryerson.com/locations/united-states/illinois/chicago-ryerson-global-headquarters' },
  { id: 'oneal', name: 'O’Neal Steel', location: 'Ambridge, PA', website: 'https://www.onealsteel.com/locations/pittsburgh-pa/' },
]

export const materials: Material[] = [
  { id: 'al-plate', sku: 'AL-6061-PL', name: 'Aluminum plate', grade: '6061-T6', form: 'Plate', spec: '0.50 in thick · mill finish', unit: 'lb' },
  { id: 'hr-sheet', sku: 'CS-A36-SH', name: 'Hot-rolled steel sheet', grade: 'A36', form: 'Sheet', spec: '0.125 in thick · hot rolled', unit: 'lb' },
  { id: 'ss-tube', sku: 'SS-304-TU', name: 'Stainless square tube', grade: '304', form: 'Tube', spec: '2 × 2 in · 0.120 in wall', unit: 'lb' },
  { id: 'cr-coil', sku: 'CS-1008-CO', name: 'Cold-rolled steel coil', grade: '1008', form: 'Coil', spec: '0.060 in thick · 48 in wide', unit: 'lb' },
  { id: 'steel-bar', sku: 'CS-1018-RD', name: 'Cold-finished round bar', grade: '1018', form: 'Bar', spec: '1.25 in diameter · cold drawn', unit: 'lb' },
  { id: 'angle', sku: 'CS-A36-AN', name: 'Structural steel angle', grade: 'A36', form: 'Angle', spec: '2 × 2 in · 0.25 in thick', unit: 'lb' },
]

function offer(materialId: string, supplierId: string, unitCents: number, minQty: number, leadDays: number, terms: string): Quote {
  return { id: materialId + '-' + supplierId, materialId, supplierId, unitCents, minQty, leadDays, terms }
}

export const quotes: Quote[] = [
  offer('al-plate', 'nox', 312, 250, 2, 'Net 30'),
  offer('al-plate', 'alro', 298, 1000, 5, 'Net 45'),
  offer('al-plate', 'ryerson', 305, 500, 4, 'Net 30'),
  offer('al-plate', 'oneal', 318, 250, 3, 'Net 30'),
  offer('hr-sheet', 'alro', 83, 500, 5, 'Net 45'),
  offer('hr-sheet', 'ryerson', 88, 250, 2, 'Net 30'),
  offer('hr-sheet', 'oneal', 86, 500, 3, 'Net 30'),
  offer('ss-tube', 'ryerson', 324, 500, 4, 'Net 30'),
  offer('ss-tube', 'alro', 339, 250, 2, 'Net 45'),
  offer('cr-coil', 'ryerson', 105, 500, 4, 'Net 30'),
  offer('cr-coil', 'oneal', 99, 1000, 7, 'Net 30'),
  offer('steel-bar', 'alro', 125, 500, 4, 'Net 45'),
  offer('steel-bar', 'oneal', 136, 250, 2, 'Net 30'),
  offer('angle', 'ryerson', 109, 1000, 6, 'Net 30'),
  offer('angle', 'oneal', 119, 250, 3, 'Net 30'),
]
