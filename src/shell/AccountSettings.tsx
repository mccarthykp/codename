import { Button, Input } from '../design/controls'
import { useRef, useState, type FormEvent } from 'react'
import { Compass, Monitor, Smartphone, Trash2, Upload, type LucideIcon } from 'lucide-react'
import { repository, type User } from '../core'
import { UserAvatar } from './UserAvatar'

// Store only a small square thumbnail, without the original file or its metadata.
async function thumbnail(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG or WebP image up to 5 MB.')
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This image could not be opened. Choose another photo.')
  })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser could not prepare the photo.')
    const side = Math.min(image.width, image.height)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 192, 192)
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192)
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    image.close()
  }
}

export function Profile({user, mobile}: {user: User; mobile: boolean}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<string | null>()
  const [phone, setPhone] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const preview = photo === undefined ? user.photo : photo ?? undefined
  const uploadLabel = preview ? 'Change photo' : 'Upload photo'
  const number = phone ?? user.phone ?? ''
  const changed = preview !== user.photo || number.trim() !== (user.phone ?? '')

  function clearFeedback() {
    setError('')
    setSaved(false)
  }

  async function selectPhoto(file: File) {
    clearFeedback()
    setBusy(true)
    try { setPhoto(await thumbnail(file)) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Choose another photo.') }
    finally { setBusy(false) }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !changed) return
    clearFeedback()
    setBusy(true)
    try {
      await repository.execute(user.id, {type: 'updateProfile', photo, phone})
      setPhoto(undefined)
      setPhone(undefined)
      setSaved(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this profile.')
    } finally { setBusy(false) }
  }

  return <form className="account-profile" onSubmit={save}>
    <div className="settings-card">
      <div className="setting-toggle-row">
        <div><strong>Profile photo</strong><small>JPG, PNG or WebP up to 5 MB</small></div>
        <div className="photo-controls">
          <UserAvatar user={{...user, photo: preview}} />
          <input ref={fileInput} hidden type="file" aria-label="Profile photo" accept="image/jpeg,image/png,image/webp"
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void selectPhoto(file)
            }} />
          <button type="button" className={mobile && preview ? 'icon-button' : 'ui-button'}
            aria-label={uploadLabel} disabled={busy} onClick={() => fileInput.current?.click()}>
            <Upload size={15} aria-hidden="true"/>
            {(!mobile || !preview) && <span className="icon-label">{mobile ? 'Upload' : uploadLabel}</span>}
          </button>
          {preview && <button type="button" className={mobile ? 'icon-button mg-remove' : 'ui-button'}
            aria-label="Remove photo" disabled={busy} onClick={() => { clearFeedback(); setPhoto(null) }}>
            {mobile ? <Trash2 aria-hidden="true"/> : 'Remove photo'}
          </button>}
        </div>
      </div>
      <div className="setting-toggle-row"><strong>Full name</strong><span>{user.name}</span></div>
      <div className="setting-toggle-row"><strong>Email</strong><span>{user.email || (user.name.includes('@') ? user.name : 'Not set')}</span></div>
      <div className="setting-toggle-row">
        <label htmlFor="profile-phone"><strong>Phone number</strong></label>
        <Input type="tel" id="profile-phone" placeholder="Not set" autoComplete="off" maxLength={32}
          value={number} disabled={busy} onChange={event => { clearFeedback(); setPhone(event.target.value) }} />
      </div>
      <div className="setting-toggle-row"><strong>Role</strong><span>{user.title}</span></div>
      <div className="setting-toggle-row"><strong>Workspace</strong><span>Demo Workspace</span></div>
    </div>
    <div className="profile-actions">
      {error ? <span role="alert">{error}</span> : <span aria-live="polite">{saved ? 'Changes saved' : 'Saved locally in this demo browser.'}</span>}
      <Button type="submit" variant="primary" disabled={busy || !changed}>Save changes</Button>
    </div>
  </form>
}

function Session({icon: Icon, name, lastSeen}: {icon: LucideIcon; name: string; lastSeen?: string}) {
  return <div className="setting-toggle-row session-row">
    <span className="session-device"><Icon size={16} aria-hidden="true" /></span>
    <div><strong>{name}</strong><small className="session-details">
      {!lastSeen && <span className="session-current">Current session</span>}
      <span>Montgomery, OH, US</span>
      {lastSeen && <span>Last seen {lastSeen}</span>}
    </small></div>
  </div>
}

export function SecurityAccess() {
  return <div className="account-security">
    <section aria-labelledby="sessions-heading">
      <header><h3 id="sessions-heading">Sessions</h3><p>Devices logged into your account</p></header>
      <div className="settings-card">
        <Session icon={Monitor} name="Brave on Windows" />
      </div>
      <div className="settings-card">
        <div className="setting-toggle-row session-heading">
          <strong>2 other sessions</strong><button type="button" disabled>Revoke all</button>
        </div>
        <Session icon={Smartphone} name="Mobile app on iOS" lastSeen="about 16 hours ago" />
        <Session icon={Compass} name="Safari on iOS" lastSeen="1 day ago" />
      </div>
    </section>
    <section aria-labelledby="passkeys-heading">
      <header><h3 id="passkeys-heading">Passkeys</h3><p>Passkeys are a secure way to sign in to your account.</p></header>
      <div className="settings-card">
        <div className="setting-toggle-row">
          <span>No passkeys registered</span><button type="button" disabled>New passkey</button>
        </div>
      </div>
    </section>
    <p className="security-note">Demo only. Sessions are simulated and security controls are inactive.</p>
  </div>
}
