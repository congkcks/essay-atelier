import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type ThemeMode = "light" | "dark";
const THEME_KEY = "margin_theme_mode";
const ThemeContext = createContext<{
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
} | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [selected, setTheme] = useState<ThemeMode>();
  const theme = selected ?? "light";
  useEffect(() => {
    if (!selected) {
      setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
      return;
    }
    document.documentElement.classList.toggle("dark", theme === "dark");
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (favicon) favicon.href = theme === "dark" ? "/favicon-dark.svg" : "/favicon.svg";
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // The current theme still works when storage is unavailable.
    }
  }, [theme, selected]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme: () => setTheme((mode) => (mode === "dark" ? "light" : "dark")),
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useThemeMode() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useThemeMode must be used inside ThemeProvider");
  return context;
}
