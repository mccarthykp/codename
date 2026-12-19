import { memo } from 'react'
import { usePresence } from './Presence'
import type { User } from '../core'

export function initials(name: string) {
  if (!name.includes('@')) {
    const words = name.trim().split(/\s+/)
    return [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])]
      .map(word => Array.from(word)[0]).join('').toUpperCase()
  }
  // Older profiles were created with the email as their display name.
  const local = name.split('@')[0]
  const parts = local.split(/[\s._+-]+/).filter(Boolean)
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : local.slice(0, 2)).toUpperCase()
}

export const AvatarContent = memo(function AvatarContent({ user }: { user: User }) {
  return user.photo
    ? <img className="avatar-photo" src={user.photo} alt="" />
    : <span aria-hidden="true">{initials(user.name)}</span>
})

export const UserAvatar = memo(function UserAvatar({ user }: { user: User }) {
  const status = usePresence(user)
  return <span className={'avatar avatar-' + user.role} data-presence={status} aria-hidden="true">
    <AvatarContent user={user} />
  </span>
})
