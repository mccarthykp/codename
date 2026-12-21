import { memo, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/styles.css'
import './preview.css'
import { Button, Card, FilterBar, Form, SelectControl, StatusBadge, TextArea } from '../src/design'
import { ModulePreview } from '../src/design/composition/ModulePreview'
import { registry } from '../src/design/composition/contract'
import { densities } from '../src/shell/useDensity'
import { useFocusModality } from '../src/design/focus'
import { useFieldCaret } from '../src/shell/useFieldCaret'
import dashboard from './workspace-ui-composer/references/supplier-performance.json'
import detail from './workspace-ui-composer/references/purchase-summary.json'
import { samples } from './samples'
import { Library } from './Library'

const grants = new Set(Object.values(registry.sources).flatMap(data => data.permissions))
const denied = new Set<string>()
const examples = {dashboard, detail}
const json = (doc: unknown) => JSON.stringify(doc, null, 2)
const Stage = memo(ModulePreview)

function Preview() {
  useFocusModality()
  useFieldCaret()
  const [example, choose] = useState<keyof typeof examples | 'library'>('dashboard')
  const [source, write] = useState(() => json(dashboard))
  const [applied, apply] = useState(source)
  const [access, setAccess] = useState('sample')
  const [theme, setTheme] = useState('system')
  const [width, resize] = useState('fit')
  const [density, setDensity] = useState<string>('Standard')
  const [editing, edit] = useState(false)
  useLayoutEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
    document.documentElement.dataset.density = density.toLowerCase()
  }, [density, theme])

  function select(key: typeof example) {
    choose(key)
    if (key === 'library') return
    const text = json(examples[key])
    write(text)
    apply(text)
  }
  return <main className="studio">
    <Card as="header" className="studio-tools">
      <div><strong>codename</strong><span>Design system {registry.designSystemVersion}</span>
        <StatusBadge tone="neutral">Local preview</StatusBadge>
      </div>
      <FilterBar label="Preview controls">
        <label>Example<SelectControl value={example} onChange={e => select(e.target.value as typeof example)}>
          <option value="library">Component library</option>
          <option value="dashboard">Supplier performance</option><option value="detail">Purchase summary</option>
        </SelectControl></label>
        <label>Theme<SelectControl value={theme} onChange={e => setTheme(e.target.value)}>
          <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
        </SelectControl></label>
        <label>Density<SelectControl value={density} onChange={e => setDensity(e.target.value)}>
          {densities.map(item => <option key={item}>{item}</option>)}
        </SelectControl></label>
        <label>Canvas<SelectControl value={width} onChange={e => resize(e.target.value)}>
          <option value="fit">Fill available space</option><option value="tablet">Tablet · 768</option>
          <option value="phone">Phone · 320</option>
        </SelectControl></label>
        {example !== 'library' && <><label>Data access<SelectControl value={access} onChange={e => setAccess(e.target.value)}>
          <option value="sample">Sample data</option><option value="none">No permissions</option>
        </SelectControl></label>
        <Button aria-expanded={editing} onClick={() => edit(!editing)}>{editing ? 'Close editor' : 'Edit JSON'}</Button></>}
      </FilterBar>
      {example !== 'library' && editing && <Form aria-label="Module editor" onSubmit={event => {
        event.preventDefault()
        apply(source)
      }}>
        <label>Module specification<TextArea spellCheck={false} rows={10} value={source}
          aria-describedby="limit" onChange={e => write(e.target.value)}/></label>
        <div className="studio-actions">
          <small id="limit">Up to {registry.limits.bytes / 1024} KB. Changes stay on this page.</small>
          <Button onClick={() => select(example)}>Reset</Button>
          <Button type="submit" variant="primary" disabled={source === applied}>Preview changes</Button>
        </div>
      </Form>}
    </Card>
    <section aria-label="Module preview" className="studio-stage" data-width={width}>
      {example === 'library' ? <Library/> : <Stage key={applied} document={applied} grants={access === 'sample' ? grants : denied} snapshot={samples}/>}
    </section>
  </main>
}

createRoot(document.getElementById('root')!).render(<Preview/>)
