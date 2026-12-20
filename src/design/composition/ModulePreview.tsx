import './module.css'
import { useMemo, useState } from 'react'
import { Boxes, ChartNoAxesColumn, ClipboardList, Landmark, Truck } from 'lucide-react'
import {
  ActivityFeed, Card, DataTable, FilterBar, MetricCard, MetricGrid, PageHeader, RecordDetail,
  SearchField, SelectControl, StatusBadge, formatEventDay, formatPercentage, formatQuantity, money,
} from '..'
import { registry, validateModule, type Field, type SourceId, type Table } from './contract'

const glyphs = {truck: Truck, boxes: Boxes, chart: ChartNoAxesColumn, landmark: Landmark, clipboard: ClipboardList}
const compare = new Intl.Collator('en-US', {numeric:true, sensitivity:'base'})
const numeric = new Set(['currency', 'days', 'percentage', 'quantity'])
type Value = string | number | null
type Row = {readonly id: string; readonly [key: string]: Value}
type Source =
  | {kind: 'metric'; value: number | null}
  | {kind: 'table'; rows: readonly Row[]}
  | {kind: 'record'; record: Row | null}
  | {kind: 'activity'; events: readonly {id: string; when: string; title: string; actor: string}[]}

// Only a trusted host supplies data, separately from the proposed document.
// The preview is deterministic and never issues a query or resolves a URL.
export type Snapshot = Readonly<Partial<Record<SourceId, Source>>>

function display(value: Value, format?: string) {
  if (value == null || value === '') return '—'
  switch (format) {
    case 'currency': return typeof value === 'number' ? money(value, value % 100 !== 0) : '—'
    case 'quantity': return typeof value === 'number' ? formatQuantity(value) : '—'
    case 'days': return typeof value === 'number' ? formatQuantity(value) + (value === 1 ? ' day' : ' days') : '—'
    case 'percentage': return typeof value === 'number' ? formatPercentage(value) : '—'
    case 'status': return <StatusBadge tone={value === 'On track' || value === 'Approved' ? 'success'
      : value === 'At risk' ? 'warning' : 'neutral'}>{value}</StatusBadge>
    case 'identifier': return <span className="identifier">{value}</span>
    default: return value
  }
}

function TablePreview({section, rows}: {section: Table; rows: readonly Row[]}) {
  const {title, columns, searchable, sortable, filterable} = section
  const [query, search] = useState('')
  const [filter, setFilter] = useState('')
  const [order, sort] = useState('')
  const source = registry.sources[section.dataSource]
  const key = filterable && 'filter' in source ? source.filter : undefined
  const values = key && [...new Set(rows.map(row => row[key]).filter(value => value != null))]
  const term = query.trim().toLowerCase()
  const matches = rows.filter(row => (!key || !filter || row[key] === filter) && (!term ||
    columns.some(({field}) => String(row[field] ?? '').toLowerCase().includes(term))))
  if (order) {
    const [field, direction] = order.split(':')
    matches.sort((a,b) => {
      const x = a[field], y = b[field]
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      const delta = typeof x === 'number' && typeof y === 'number' ? x - y : compare.compare(String(x), String(y))
      return direction === 'desc' ? -delta : delta
    })
  }
  return <Card>
    <h2>{title}</h2>
    {(searchable || sortable || key) && <FilterBar label={title + ' controls'}>
      {searchable && <SearchField aria-label={'Search ' + title} placeholder="Search records…"
        value={query} onValueChange={search}/>}
      {values && <SelectControl aria-label={'Filter ' + title} value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">All statuses</option>
        {values.map(value => <option key={value}>{value}</option>)}
      </SelectControl>}
      {sortable && <SelectControl aria-label={'Sort ' + title} value={order} onChange={event => sort(event.target.value)}>
        <option value="">Default order</option>
        {columns.map(({field,label}) => <optgroup key={field} label={label}>
          <option value={field + ':asc'}>{label} ↑</option><option value={field + ':desc'}>{label} ↓</option>
        </optgroup>)}
      </SelectControl>}
    </FilterBar>}
    <DataTable<Row> label={title} rows={matches} rowId={row => row.id} className="ui-table-stack"
      empty={rows.length ? 'No matching records' : 'No records'}
      columns={columns.map(({field, label, format}: Field) => ({
        heading:label, compactLabel:label, kind:numeric.has(format ?? '') ? 'number' : undefined,
        cell: row => display(row[field], format),
      }))}/>
  </Card>
}

export function ModulePreview({document, grants, snapshot}: {
  document: string; grants: ReadonlySet<string>; snapshot: Snapshot
}) {
  const result = useMemo(() => validateModule(document, grants), [document, grants])
  if (!result.ok) return <p role="alert">{result.reason}</p>
  const {module} = result
  const Glyph = glyphs[module.icon as keyof typeof glyphs]
  return <div className="ui-module" data-layout={module.layout.type}>
    <PageHeader title={<><Glyph aria-hidden="true"/>{module.name}</>} description={module.description}/>
    {module.layout.sections.map(section => {
      if (section.type === 'metric-grid') {
        return <MetricGrid key={section.type}>{section.children.map(metric => {
          const data = snapshot[metric.dataSource]
          return <MetricCard key={metric.dataSource} label={metric.label}
            value={data?.kind === 'metric' ? display(data.value, metric.format) : '—'}/>
        })}</MetricGrid>
      }
      const data = snapshot[section.dataSource]
      const key = section.dataSource
      if (section.type === 'data-table' && data?.kind === 'table') {
        return <TablePreview key={key} section={section} rows={data.rows.slice(0, registry.limits.rows)}/>
      }
      if (section.type === 'record-detail' && data?.kind === 'record') {
        const {record} = data
        return <Card key={key}><h2>{section.title}</h2>
          {record ? <RecordDetail fields={section.fields.map(({label,field,format}) => ({
            label, value:display(record[field],format),
          }))}/> : <p className="ui-empty">No record</p>}
        </Card>
      }
      if (section.type === 'activity-feed' && data?.kind === 'activity') {
        return <Card key={key}><h2>{section.title}</h2>
          {data.events.length ? <ActivityFeed items={data.events.slice(0, registry.limits.rows).map(event => ({
            ...event, at:<time dateTime={event.when}>{formatEventDay(event.when)}</time>,
          }))}/> : <p className="ui-empty">No activity</p>}
        </Card>
      }
      return <Card key={key}><h2>{section.title}</h2><p className="ui-empty">Data unavailable</p></Card>
    })}
  </div>
}
