import { useState } from 'react';

const KEY = 'pnb.theme';

function isLight() {
  return document.documentElement.classList.contains('light');
}

/** Dark is the default; this toggles the `.light` class on <html> and remembers it. */
export function ThemeToggle() {
  const [light, setLight] = useState(isLight);

  function toggle() {
    const next = !light;
    document.documentElement.classList.toggle('light', next);
    try {
      localStorage.setItem(KEY, next ? 'light' : 'dark');
    } catch {
      /* storage unavailable */
    }
    setLight(next);
  }

  return (
    <button type="button" className="btn ghost" onClick={toggle} aria-label="Toggle light theme">
      {light ? 'Dark' : 'Light'}
    </button>
  );
}
