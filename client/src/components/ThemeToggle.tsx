import { useTheme } from '../lib/theme'
import { switchThemeWithWipe } from '../lib/themeWipe'

/** Light/dark switch: the knob slides left for light, right for dark, and the new theme pours out from it. */
export function ThemeToggle() {
  const theme = useTheme()
  const dark = theme === 'dark'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      className="theme-toggle"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        switchThemeWithWipe(dark ? 'light' : 'dark', { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      }}
    >
      <span className="theme-toggle-icon" aria-hidden="true">
        ☀
      </span>
      <span className="theme-toggle-icon" aria-hidden="true">
        ☾
      </span>
      <span className="theme-toggle-knob" aria-hidden="true" />
    </button>
  )
}
