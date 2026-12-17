import { setTheme, useTheme } from '../lib/theme'

/** Light/dark switch: the knob slides left for light, right for dark. */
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
      onClick={() => setTheme(dark ? 'light' : 'dark')}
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
