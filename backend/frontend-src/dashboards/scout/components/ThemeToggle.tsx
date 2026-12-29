/**
 * ThemeToggle — switches this dashboard between its light and dark theme.
 *
 * The choice is kept on this device (localStorage "enejistats_theme") and applied to <html data-theme>
 * before the page paints by the small script in the dashboard's template, so there is no flash.
 * The dark colours themselves are in styles/theme-dark.css (generated from this dashboard's own styles).
 */
import { useCallback, useEffect, useState } from 'preact/hooks';

type Theme = 'light' | 'dark';
const STORAGE_KEY = 'enejistats_theme';

const currentTheme = (): Theme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0b1220' : '#004aad');
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => { applyTheme(theme); }, [theme]);

  // Another tab of the same dashboard changed the theme: follow it.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && (event.newValue === 'dark' || event.newValue === 'light')) setTheme(event.newValue);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggle = useCallback(() => {
    setTheme((now) => {
      const next: Theme = now === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(STORAGE_KEY, next); } catch { /* private browsing: the choice lasts for this visit */ }
      return next;
    });
  }, []);

  const dark = theme === 'dark';
  return (
    <button type="button" class="theme-toggle" onClick={toggle} aria-pressed={dark}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}>
      <i class={`fas ${dark ? 'fa-sun' : 'fa-moon'}`} aria-hidden="true"></i>
    </button>
  );
}
