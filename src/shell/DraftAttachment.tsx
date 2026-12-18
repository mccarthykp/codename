import { useLayoutEffect, useState } from 'react'
import { FileText, X } from 'lucide-react'
import { Dialog } from '../management/shared'
import { OverlayPresence } from './OverlayPresence'

export function DraftAttachment({file, disabled, remove}: {file: File; disabled: boolean; remove: () => void}) {
  const [url, setUrl] = useState<string>()
  const [preview, setPreview] = useState(false)

  // Only the visible draft owns image URLs. The file stays local, even on send.
  useLayoutEffect(() => {
    if (!file.type.startsWith('image/') && (file.type || !/\.(avif|gif|jpe?g|png|svg|webp|bmp|heic)$/i.test(file.name))) return
    const source = URL.createObjectURL(file)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [file])

  return <div className={url ? 'draft-file draft-image' : 'draft-file'}>
    {url ? <button type="button" className="draft-thumbnail" aria-label={'Preview ' + file.name}
      aria-haspopup="dialog" onClick={() => setPreview(true)}>
      <img src={url} alt="" decoding="async" onError={() => setUrl(undefined)}/>
    </button> : <>
      <FileText size={16} aria-hidden="true"/>
      <span className="truncate">{file.name}</span>
    </>}
    <button className="icon-button" type="button" aria-label={'Remove ' + file.name} disabled={disabled}
      onClick={remove}><X aria-hidden="true"/></button>
    <OverlayPresence>
      {url && preview && <Dialog title={file.name} confirmation={false} close={() => setPreview(false)}>
        <img className="attachment-preview" src={url} alt={file.name}/>
      </Dialog>}
    </OverlayPresence>
  </div>
}
