import { useState } from 'react'
import { SettingToggleRow } from '../../shell/SettingToggleRow'
import { useEmojiPreference } from './relayPreferences'

export function RelayPreferences({userId}: {userId: string}) {
  const [autoConvert, toggleEmoji] = useEmojiPreference(userId)
  const [emojiError, setEmojiError] = useState(false)
  return <>
    <SettingToggleRow title="Automatically convert emoji names"
      description="Turn names like :smile: into emoji in Relay chats."
      checked={autoConvert} onChange={() => {
        try { toggleEmoji(); setEmojiError(false) } catch { setEmojiError(true) }
      }}/>
    {emojiError && <p role="alert">The browser could not save your emoji preference.</p>}
  </>
}
