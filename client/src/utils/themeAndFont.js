export const AVAILABLE_FONTS = [
  { id: 'Cairo', name: 'Cairo (الافتراضي)', family: "'Cairo', 'Segoe UI', Tahoma, sans-serif" },
  { id: 'Tajawal', name: 'Tajawal (تجوال)', family: "'Tajawal', 'Segoe UI', Tahoma, sans-serif" },
  { id: 'Almarai', name: 'Almarai (المراعي)', family: "'Almarai', 'Segoe UI', Tahoma, sans-serif" },
  { id: 'Readex Pro', name: 'Readex Pro (ريدكس برو)', family: "'Readex Pro', 'Segoe UI', Tahoma, sans-serif" },
  { id: 'IBM Plex Sans Arabic', name: 'IBM Plex Sans Arabic', family: "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif" },
  { id: 'Changa', name: 'Changa (تشانجا العريض)', family: "'Changa', 'Segoe UI', Tahoma, sans-serif" }
];

export function applySystemFont(fontName) {
  const chosen = AVAILABLE_FONTS.find(f => f.id === fontName) || AVAILABLE_FONTS[0];
  document.documentElement.style.setProperty('--app-font', chosen.family);
  document.documentElement.style.setProperty('--font-sans', chosen.family);
  if (typeof document !== 'undefined') {
    if (document.body) {
      document.body.style.setProperty('font-family', chosen.family, 'important');
    }
    const rootEl = document.getElementById('root');
    if (rootEl) {
      rootEl.style.setProperty('font-family', chosen.family, 'important');
    }
  }
  localStorage.setItem('system_font', chosen.id);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('system_font_changed', { detail: { font: chosen } }));
  }
}

export function applySystemTheme(theme) {
  const root = document.documentElement;
  let effectiveTheme = theme;
  if (!effectiveTheme || effectiveTheme === 'auto') {
    effectiveTheme = (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }

  if (effectiveTheme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  localStorage.setItem('system_theme', theme || 'light');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('system_theme_changed', { detail: { theme, effectiveTheme } }));
  }
}

export function getCurrentTheme() {
  if (typeof window === 'undefined') return 'light';
  return localStorage.getItem('system_theme') || 'light';
}

export function toggleSystemTheme() {
  const current = getCurrentTheme();
  const isDark = document.documentElement.classList.contains('dark');
  const next = isDark ? 'light' : 'dark';
  applySystemTheme(next);
  return next;
}

export function initSystemPreferences() {
  if (typeof window === 'undefined') return;
  const savedFont = localStorage.getItem('system_font') || 'Cairo';
  const savedTheme = localStorage.getItem('system_theme') || 'light';
  applySystemFont(savedFont);
  applySystemTheme(savedTheme);

  // Listen to OS color scheme changes when on auto
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      const current = localStorage.getItem('system_theme') || 'light';
      if (current === 'auto') {
        applySystemTheme('auto');
      }
    });
  }
}
