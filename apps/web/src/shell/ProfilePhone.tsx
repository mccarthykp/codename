import type { ChangeEvent, ClipboardEvent } from 'react'
import { Input } from '../design/controls'

const mask = '--- --- ----'

// Earlier demo profiles and numbers copied from a contact can include punctuation.
export function phoneDigits(value: string) {
  const digits = value.replace(/\D/g, '')
  return digits.length === 11 && /^\s*\+1/.test(value) ? digits.slice(1) : digits
}

function grouped(digits: string) {
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)].filter(Boolean).join(' ')
}

export function ProfilePhone({digits, disabled, invalid, onChange}: {
  digits: string; disabled: boolean; invalid: boolean; onChange: (digits: string) => void
}) {
  const value = grouped(digits)

  function update(field: HTMLInputElement, next: string, offset: number) {
    // Reformat before placing the caret so React doesn't move it to the end.
    const display = grouped(next)
    if (field.value !== display) field.value = display
    const caret = grouped(next.slice(0, offset)).length
    field.setSelectionRange(caret, caret)
    if (next !== digits) onChange(next)
  }

  function edit(event: ChangeEvent<HTMLInputElement>) {
    const field = event.currentTarget
    const {inputType, data} = event.nativeEvent as InputEvent
    const before = field.value.slice(0, field.selectionStart ?? field.value.length)
    let offset = phoneDigits(before).length
    let next = phoneDigits(field.value)
    if ((data && !/\d/.test(data)) || (next.length > 10 && next.length >= digits.length)) {
      update(field, digits, Math.max(0, offset - phoneDigits(data ?? '').length))
      return
    }
    // A soft keyboard can delete just the space between two groups.
    if (next === digits && field.value.length < value.length &&
        (inputType === 'deleteContentBackward' || inputType === 'deleteContentForward')) {
      if (inputType === 'deleteContentBackward') offset--
      next = digits.slice(0, offset) + digits.slice(offset + 1)
    }
    update(field, next, offset)
  }

  function paste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault()
    const field = event.currentTarget
    const inserted = phoneDigits(event.clipboardData.getData('text'))
    const start = phoneDigits(value.slice(0, field.selectionStart!)).length
    const end = phoneDigits(value.slice(0, field.selectionEnd!)).length
    const next = digits.slice(0, start) + inserted + digits.slice(end)
    if (inserted && next.length <= 10) update(field, next, start + inserted.length)
  }

  return <div className="profile-phone">
    <Input type="tel" inputMode="numeric" id="profile-phone" placeholder={mask} autoComplete="off"
      aria-invalid={invalid} aria-describedby={invalid ? 'profile-phone-error' : undefined}
      value={value} disabled={disabled} onChange={edit} onPaste={paste} />
    {value && value.length < mask.length &&
      <span aria-hidden="true">{mask.slice(value.length).padStart(mask.length)}</span>}
  </div>
}
