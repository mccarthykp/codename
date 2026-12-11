import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

type Theme = 'light' | 'dark'
const storageKey = 'codename.theme'
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')

function preference(): Theme | null {
  const value = document.documentElement.dataset.theme
  return value === 'light' || value === 'dark' ? value : null
}

export function ThemeToggle() {
  const [choice, setChoice] = useState(preference)
  const [systemDark, setSystemDark] = useState(systemTheme.matches)
  const current = choice ?? (systemDark ? 'dark' : 'light')
  const next = current === 'dark' ? 'light' : 'dark'
  const label = 'Switch to ' + next + ' mode'

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return
      const value = event.newValue
      if (value === 'light' || value === 'dark') document.documentElement.dataset.theme = value
      else delete document.documentElement.dataset.theme
      setChoice(preference())
    }
    const updateSystem = () => setSystemDark(systemTheme.matches)
    systemTheme.addEventListener('change', updateSystem)
    window.addEventListener('storage', sync)
    updateSystem()
    return () => {
      systemTheme.removeEventListener('change', updateSystem)
      window.removeEventListener('storage', sync)
    }
  }, [])

  function toggle() {
    document.documentElement.dataset.theme = next
    setChoice(next)
    try { localStorage.setItem(storageKey, next) } catch { /* The preference still applies in this tab. */ }
  }
  return <button type="button" className="icon-button theme-toggle" title={label} aria-label={label} onClick={toggle}>
    {next === 'light' ? <Sun size={18} aria-hidden="true"/> : <Moon size={18} aria-hidden="true"/>}
  </button>
}
