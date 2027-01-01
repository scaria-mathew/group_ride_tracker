import React, { createContext, useContext, useState, useEffect } from 'react';

const ThemeContext = createContext(null);

/**
 * Resolve 'auto' based on local time:
 * 6:00 AM (06:00) to 5:59 PM (17:59) -> 'light'
 * 6:00 PM (18:00) to 5:59 AM (05:59) -> 'dark'
 */
function getTimeBasedTheme() {
  const hour = new Date().getHours();
  return hour >= 6 && hour < 18 ? 'light' : 'dark';
}

export function ThemeProvider({ children }) {
  const [themeMode, setThemeMode] = useState(() => {
    return localStorage.getItem('grt_theme') || 'auto';
  });
  const [resolvedTheme, setResolvedTheme] = useState(() => {
    const saved = localStorage.getItem('grt_theme') || 'auto';
    return saved === 'auto' ? getTimeBasedTheme() : saved;
  });

  useEffect(() => {
    localStorage.setItem('grt_theme', themeMode);

    const applyTheme = () => {
      const next = themeMode === 'auto' ? getTimeBasedTheme() : themeMode;
      setResolvedTheme(next);
      document.documentElement.setAttribute('data-theme', next);
    };

    applyTheme();

    // Re-check every minute when in 'auto' mode so it switches at 6 AM / 6 PM
    if (themeMode !== 'auto') return;
    const timer = setInterval(applyTheme, 60000);
    return () => clearInterval(timer);
  }, [themeMode]);

  return (
    <ThemeContext.Provider value={{ themeMode, setThemeMode, resolvedTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
