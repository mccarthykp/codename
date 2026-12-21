import { useState } from 'react'
import { Check, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import {
  Button, Card, CountBadge, Dialog, DialogActions, FilterBar, Form, IconButton, Input, PageHeader, SelectControl,
  StatusBadge, Tag, TextArea, money,
} from '../src/design'
import foundations from './foundations.tokens.json'

const spacing = Object.entries(foundations.space).flatMap(([key, entry]) =>
  typeof entry === 'object' && /^space-([1-6]|8|10|12)$/.test(key) ? [{key, pixels:entry.$value.value}] : [])

// Direct imports ensure each example follows the same implementation and
// user preferences as the product. There is no publishing or data client here.
export function Library() {
  const [open, show] = useState(false)
  const [part, change] = useState('Valve body')
  const [quantity, setQuantity] = useState('24')
  const [unit, setUnit] = useState('pieces')
  const [note, setNote] = useState('')
  const [draft, setDraft] = useState('Draft')

  function reset() {
    change('Valve body')
    setQuantity('24')
    setUnit('pieces')
    setNote('')
    setDraft('Draft')
    show(false)
  }

  return <div className="library">
    <PageHeader title="Component library" description="Shared styles and interactive controls for the workspace."/>
    <div className="library-grid">
      <Card>
        <h2>Typography</h2>
        <dl className="library-type">
          <div><dt>Page title</dt><dd className="library-title">Purchase orders</dd></div>
          <div><dt>Section</dt><dd className="library-section">Scheduled receipts</dd></div>
          <div><dt>Label</dt><dd className="library-label">Dock assignment</dd></div>
          <div><dt>Body</dt><dd>Inspect the shipment before receiving.</dd></div>
          <div><dt>Metadata</dt><dd><small>Updated 12 minutes ago</small></dd></div>
          <div><dt>Identifier</dt><dd><code>PO-1042</code></dd></div>
          <div><dt>Amount</dt><dd>{money(476800, true)}</dd></div>
          <div><dt>Debt</dt><dd>{money(180000, true, 'debt')}</dd></div>
        </dl>
      </Card>
      <Card>
        <h2>Spacing</h2>
        <dl className="library-space">{spacing.map(({key,pixels}) => <div key={key}>
          <dt><code>{key}</code></dt>
          <dd><span style={{width:'var(--' + key + ')'}}/>{pixels} px</dd>
        </div>)}</dl>
      </Card>
      <Card>
        <h2>Actions and status</h2>
        <FilterBar label="Sample actions">
          <Button variant="primary" onClick={() => setDraft('Approved')}><Check aria-hidden="true"/>Approve</Button>
          <Button variant="secondary" onClick={() => setDraft('Draft')}><Pencil aria-hidden="true"/>Revise</Button>
          <Button onClick={() => setQuantity(String((Number(quantity) || 0) + 1))}><Plus aria-hidden="true"/>Add one</Button>
          <IconButton label="Reset example" icon={RotateCcw} onClick={reset}/>
        </FilterBar>
        <FilterBar label="Action states">
          <Button variant="destructive" onClick={() => show(true)}><Trash2 aria-hidden="true"/>Discard</Button>
          <Button pill variant="outline" onClick={() => setDraft('On hold')}>Hold</Button>
          <Button disabled>Unavailable</Button>
          <Button busy>Saving…</Button>
        </FilterBar>
        <div className="library-tags">
          <StatusBadge tone="neutral">Draft</StatusBadge><StatusBadge tone="info">Open</StatusBadge>
          <StatusBadge tone="success">Approved</StatusBadge><StatusBadge tone="warning">On hold</StatusBadge>
          <StatusBadge tone="danger">Past due</StatusBadge>
        </div>
        <div className="library-tags"><Tag>Aluminum</Tag><Tag>6061-T6</Tag>Orders <CountBadge value={12}/></div>
        <output className="library-preview">{part || 'Untitled'} · {quantity || 0} {unit} · {draft}</output>
      </Card>
      <Card>
        <h2>Form controls</h2>
        <Form aria-label="Sample order" onSubmit={event => { event.preventDefault(); setDraft('Saved in preview') }}>
          <label>Part name<Input required value={part} onChange={event => change(event.target.value)}/></label>
          <div className="library-inputs">
            <label>Quantity<Input type="number" required min={1} value={quantity} onChange={event => setQuantity(event.target.value)}/></label>
            <label>Unit<SelectControl value={unit} onChange={event => setUnit(event.target.value)}>
              <option>pieces</option><option>boxes</option>
            </SelectControl></label>
          </div>
          <label>Note<TextArea rows={2} value={note} placeholder="Add a note…" onChange={event => setNote(event.target.value)}/></label>
          <div className="library-tags">
            <Button type="submit" variant="primary">Save example</Button>
            <Button onClick={reset}>Reset</Button>
          </div>
        </Form>
      </Card>
    </div>
    {open && <Dialog title="Discard changes?" close={() => show(false)} confirmation
      description="This restores the sample order.">
      <DialogActions>
        <Button onClick={() => show(false)}>Cancel</Button>
        <Button variant="destructive" onClick={reset}>Discard</Button>
      </DialogActions>
    </Dialog>}
  </div>
}
