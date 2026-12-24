import { useEffect, useState } from 'react'

type Theme = 'light' | 'dark'
const storageKey = 'codename.theme'

function preference(): Theme | null {
  const value = document.documentElement.dataset.theme
  return value === 'light' || value === 'dark' ? value : null
}

export function useTheme() {
  const [choice, setChoice] = useState(preference)

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return
      const value = event.newValue
      if (value === 'light' || value === 'dark') document.documentElement.dataset.theme = value
      else delete document.documentElement.dataset.theme
      setChoice(preference())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function change(value: Theme | null) {
    if (value) document.documentElement.dataset.theme = value
    else delete document.documentElement.dataset.theme
    setChoice(value)
    try {
      if (value) localStorage.setItem(storageKey, value)
      else localStorage.removeItem(storageKey)
    } catch { /* The preference still applies in this tab. */ }
  }
  return { choice, change }
}
