import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useOverlayFade } from '../shell/OverlayPresence'
import { useBackdropDismiss } from '../shell/useBackdropDismiss'
import { IconButton } from './controls'
import { showDialog } from './focus'

type Props = {
  title: string
  description?: ReactNode
  close: () => void
  children: ReactNode
  confirmation?: boolean
  className?: string
}

// Native modal focus containment, escape and restoration for every module.
// Require an explicit choice on confirmations, even for a drag onto the scrim.
export function Dialog({title, description, close, children, confirmation, className}: Props) {
  const heading = useId()
  const detail = useId()
  const backdrop = useBackdropDismiss(confirmation ? undefined : close)
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    showDialog(dialog)
    return () => dialog.close()
  }, [])
  useOverlayFade(ref)
  return <dialog {...backdrop} ref={ref} className={className ? 'ui-dialog ' + className : 'ui-dialog'} aria-labelledby={heading}
    aria-describedby={description ? detail : undefined}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close() }}>
    <div className="ui-dialog-body overlay-scroll">
      <header>
        <div className="ui-dialog-heading">
          <h2 id={heading} tabIndex={-1}>{title}</h2>
          <IconButton className="close-button" label="Close dialog" icon={X} onClick={close}/>
        </div>
        {description && <p id={detail}>{description}</p>}
      </header>
      {children}
    </div>
  </dialog>
}

export function DialogActions({children}: {children: ReactNode}) {
  return <div className="ui-dialog-actions">{children}</div>
}
