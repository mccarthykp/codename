import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { IconButton } from '../design/controls'
import { useOverlayFade } from './OverlayPresence'
import { useBackdropDismiss } from './useBackdropDismiss'
import type { SettingsProps } from './SettingsDialog'

const load = () => import('./SettingsDialog')
export function prepareSettings() {
  // Opening the account menu is a strong intent signal. A failed preload may retry on open.
  void load().catch(() => {})
}

function Status({close, failed}: Pick<SettingsProps,'close'> & {failed?: boolean}) {
  return <>
    <IconButton className="close-button settings-close" label="Close settings" icon={X} onClick={close}/>
    <p className="col-span-full self-center text-center p-panel-inset text-muted" role={failed ? 'alert' : 'status'}>
      {failed ? 'Couldn’t load settings. Refresh and try again.' : 'Loading settings…'}
    </p>
  </>
}
const Panels = lazy(() => load().catch(() => ({
  default: ({close}:SettingsProps) => <Status close={close} failed/>,
})))

// Keep focus, Escape, touch scroll locking and the backdrop active even on a cold load.
export function SettingsOverlay(props: SettingsProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const backdrop = useBackdropDismiss(props.close)
  const [detail, setDetail] = useState(true)
  // Open the named modal before mounting its controls, so a cold load or
  // cached panel never sends the first focus event to the close button.
  const [ready, setReady] = useState(false)
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    setReady(true)
    return () => node.close()
  }, [])
  useOverlayFade(dialog)
  return <dialog {...backdrop} ref={dialog} className={'settings-dialog' + (detail ? ' show-detail' : '')}
    aria-label="Settings" onCancel={event => {
      // Closing a native file picker also emits cancel from its input.
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      props.close()
    }}>
    {ready && <Suspense fallback={<Status close={props.close}/>}>
      <Panels {...props} detail={detail} setDetail={setDetail}/>
    </Suspense>}
  </dialog>
}
