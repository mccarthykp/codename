import { attachmentName } from '../core'
import { IconButton } from '../design/controls'
import { useLayoutEffect, useState } from 'react'
import { Download, FileText, X } from 'lucide-react'
import { Dialog } from '../design/Dialog'
import { OverlayPresence } from './OverlayPresence'

function download(file:File, name:string) {
  // Never navigate the tab to user-supplied HTML, SVG or other active content.
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file.slice(0, file.size, 'application/octet-stream'))
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function DraftAttachment({file, disabled, remove, rasterOnly = false}: {
  file: File; disabled?: boolean; remove?: () => void; rasterOnly?: boolean
}) {
  const [url, setUrl] = useState<string>()
  const [preview, setPreview] = useState(false)

  // Only mounted thumbnails own object URLs. Relay limits previews to raster
  // images because received files may come from another workspace user.
  useLayoutEffect(() => {
    if (rasterOnly && !/^image\/(?:avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i.test(file.type)) return
    if (!file.type.startsWith('image/') && (file.type || !/\.(avif|gif|jpe?g|png|svg|webp|bmp|heic)$/i.test(file.name))) return
    const source = URL.createObjectURL(file)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [file, rasterOnly])

  const name = attachmentName(file.name)
  return <div className={url ? 'draft-file draft-image' : 'draft-file'}>
    {url ? <button type="button" className="draft-thumbnail" aria-label={'Preview ' + name}
      aria-haspopup="dialog" onClick={() => setPreview(true)}>
      <img src={url} alt="" decoding="async" onError={() => setUrl(undefined)}/>
    </button> : <>
      <FileText size={16} aria-hidden="true"/>
      <span className="truncate">{name}</span>
    </>}
    {remove ? <IconButton icon={X} label={'Remove ' + name} disabled={disabled}
      onClick={remove}/> :
      <IconButton icon={Download} label={'Download ' + name}
        onClick={() => download(file, name)}/>}
    <OverlayPresence>
      {url && preview && <Dialog title={name} confirmation={false} close={() => setPreview(false)}>
        <img className="attachment-preview" src={url} alt={name}/>
      </Dialog>}
    </OverlayPresence>
  </div>
}
