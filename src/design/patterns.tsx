import { Children, type HTMLAttributes, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export function Card({as: Surface = 'section', className = '', children, ...props}: HTMLAttributes<HTMLElement> & {
  as?: 'section' | 'article' | 'div' | 'header'
}) {
  return <Surface className={'ui-card ' + className} {...props}>{children}</Surface>
}

export function PageHeader({title, description, className = '', children}: {
  title: ReactNode; description?: ReactNode; className?: string; children?: ReactNode
}) {
  return <header className={'ui-page-header ' + className}>
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children}
  </header>
}

export function MetricGrid({children, className = ''}: {children: ReactNode; className?: string}) {
  return <div className={'ui-metrics ' + className} data-columns={Math.min(4, Children.count(children))}>{children}</div>
}

export function MetricCard({label, value, icon: Icon, detail, className = ''}: {
  label: string; value: ReactNode; icon?: LucideIcon; detail?: ReactNode; className?: string
}) {
  return <Card as="article" className={'ui-metric ' + className}>
    <div><span>{label}</span>{Icon && <Icon aria-hidden="true"/>}</div>
    <strong>{value}</strong>
    {detail && <small>{detail}</small>}
  </Card>
}

type Column<Row> = {
  heading: string
  compactLabel?: string
  kind?: 'identifier' | 'number' | 'status'
  cell: (row: Row) => ReactNode
}

// Source adapters supply typed values and stable row identifiers. Layout,
// column headings, compact labels, text alignment and empty states stay here.
export function DataTable<Row>({label, rows, columns, rowId, currentId, className = '', empty}: {
  label: string; rows: readonly Row[]; columns: readonly Column<Row>[]
  rowId: (row: Row) => string; currentId?: string; className?: string; empty?: ReactNode
}) {
  const keyed = columns.map(({heading, kind, ...rest}) => ({
    heading, ...rest, className: kind === 'number' ? 'numeric' : kind === 'identifier' ? 'identifier' : undefined,
  }))
  if (!rows.length) return <p className="ui-empty" role="status">{empty ?? 'No records'}</p>
  return <div className={'ui-table ' + className}>
    <table aria-label={label}>
      <thead><tr>{keyed.map(col => <th key={col.heading} scope="col" className={col.className}>{col.heading}</th>)}</tr></thead>
      <tbody>{rows.map(row => {
        const key = rowId(row)
        return <tr key={key} aria-current={key === currentId || undefined}>
          {keyed.map(({heading, className, compactLabel, cell}) =>
            <td key={heading} className={className} data-label={compactLabel}>{cell(row)}</td>)}
        </tr>
      })}</tbody>
    </table>
  </div>
}
