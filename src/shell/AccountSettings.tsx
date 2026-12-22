import { Button, IconButton } from '../design/controls'
import { useRef, useState, type FormEvent } from 'react'
import { Compass, Monitor, Smartphone, Trash2, Upload, type LucideIcon } from 'lucide-react'
import { profilePhoneError, repository, type User } from '../core'
import { phoneDigits, ProfilePhone } from './ProfilePhone'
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
  const savedPhone = phoneDigits(user.phone ?? '')
  const number = phone ?? savedPhone
  const phoneError = profilePhoneError(number)
  const canSave = !busy && !phoneError && (preview !== user.photo || number !== savedPhone)

  function clearFeedback() {
    setError('')
    setSaved(false)
  }

  function removePhoto() {
    clearFeedback()
    setPhoto(null)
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
    if (!canSave) return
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
        <div><strong>Profile photo</strong><small id="profile-photo-help">JPG, PNG or WebP up to 5 MB</small></div>
        <div className="photo-controls">
          <input ref={fileInput} hidden type="file" aria-label="Profile photo" accept="image/jpeg,image/png,image/webp"
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void selectPhoto(file)
            }} />
          <button type="button" className="profile-photo-button" aria-label={uploadLabel} data-tooltip="left"
            aria-describedby="profile-photo-help" disabled={busy} onClick={() => fileInput.current?.click()}>
            <UserAvatar user={{...user, photo: preview}} />
            <Upload aria-hidden="true"/>
          </button>
          {preview && (mobile
            ? <IconButton className="mg-remove" label="Remove photo" icon={Trash2} disabled={busy} onClick={removePhoto} />
            : <Button disabled={busy} onClick={removePhoto}>Remove photo</Button>)}
        </div>
      </div>
      <div className="setting-toggle-row"><strong>Full name</strong><span>{user.name}</span></div>
      <div className="setting-toggle-row"><strong>Email</strong><span>{user.email || (user.name.includes('@') ? user.name : 'Not set')}</span></div>
      <div className="setting-toggle-row">
        <label htmlFor="profile-phone"><strong>Phone number</strong></label>
        <ProfilePhone digits={number} disabled={busy} invalid={!!phoneError}
          onChange={digits => { clearFeedback(); setPhone(digits) }} />
        {phoneError && <span className="profile-phone-error" id="profile-phone-error" role="alert">{phoneError}</span>}
      </div>
      <div className="setting-toggle-row"><strong>Role</strong><span>{user.title}</span></div>
      <div className="setting-toggle-row"><strong>Workspace</strong><span>Demo Workspace</span></div>
    </div>
    <div className="profile-actions">
      {error ? <span role="alert">{error}</span> : <span aria-live="polite">{saved ? 'Changes saved' : 'Saved locally in this demo browser.'}</span>}
      <Button type="submit" variant="primary" disabled={!canSave}>Save changes</Button>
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
