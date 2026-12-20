import { Fragment, forwardRef, useId, type ButtonHTMLAttributes, type FormHTMLAttributes, type ReactNode } from 'react'
import { Plus } from 'lucide-react'

type Items = {label: string; value: ReactNode}[]
export function RecordDetail({fields, grid = false}: {fields: Items; grid?: boolean}) {
  const Pair = grid ? 'div' : Fragment
  return <dl className={grid ? 'ui-detail-grid' : 'ui-record'}>
    {fields.map(({label,value}) => <Pair key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></Pair>)}
  </dl>
}

export function ActivityFeed({items}: {items: readonly {
  id: string; title: string; actor: string; at: ReactNode; detail?: ReactNode
}[]}) {
  return <ol className="ui-activity">{items.map(({id,title,actor,at,detail}) =>
    <li key={id}><span className="ui-activity-mark"><span className="checkmark" aria-hidden="true"/></span>
      <strong className="icon-label">{title}</strong>
      <div className="ui-event-details"><small>{actor} · {at}</small>
        {detail && <p>{detail}</p>}</div></li>)}</ol>
}

// Decisions are controlled by the feature. Never infer approval rights from
// how the panel is rendered or which buttons happen to be visible.
export function ApprovalPanel({current, summary, fields, children}: {
  current?: boolean; summary: ReactNode; fields: Items; children: ReactNode
}) {
  return <article aria-current={current || undefined}>
    <div className="ui-approval-summary">{summary}</div>
    <div className="ui-approval-details"><RecordDetail fields={fields} grid/></div>
    {children}
  </article>
}

export function FilterBar({label, children, className = ''}: {
  label: string; children: ReactNode; className?: string
}) {
  return <div role="group" aria-label={label} className={'ui-filter-bar ' + className}>{children}</div>
}

export function SettingsGroup({title, children}: {title: string; children: ReactNode}) {
  const id = useId()
  return <section className="ui-settings-group" aria-labelledby={id}><h3 id={id}>{title}</h3>
    <div className="settings-card settings-list">{children}</div>
  </section>
}

export function Form({className = '', children, ...props}: FormHTMLAttributes<HTMLFormElement>) {
  return <form className={'ui-form ' + className} {...props}>{children}</form>
}

type AddRowProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'children'> & {label: string}
export const AddRow = forwardRef<HTMLButtonElement, AddRowProps>(function AddRow({label, className = '', ...props}, ref) {
  return <button type="button" ref={ref} className={('mg-add-trigger ' + className).trim()} {...props}>
    <Plus size={16} aria-hidden="true"/><span className="icon-label">{label}</span>
  </button>
})
