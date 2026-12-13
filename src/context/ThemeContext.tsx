import React, { useEffect, useState } from 'react';
import { ThemeContext } from './useTheme';
import type { ThemeMode } from './useTheme';

const THEME_STORAGE_KEY = 'ANTIGRAVITY_TRAVEL_PLATFORM_V1_theme';

function getInitialTheme(): ThemeMode {
  // public/theme-init.js (loaded by index.html) already stamps documentElement.dataset.theme before paint
  // (avoids a flash of the wrong theme) — read that back as the source of truth.
  const fromDom = document.documentElement.dataset.theme;
  if (fromDom === 'light' || fromDom === 'dark') return fromDom;
  return 'dark';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const setTheme = (next: ThemeMode) => setThemeState(next);
  const toggleTheme = () => setThemeState(current => (current === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};
