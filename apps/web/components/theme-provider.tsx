"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export type Theme = "light" | "dark" | "system";

type ThemeContextValue = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

const COOKIE_NAME = "theme";
const ThemeContext = createContext<ThemeContextValue | null>(null);
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");
}

function readCookie(): Theme | null {
  const match = document.cookie.match(
    /(?:^|; )theme=(light|dark|system)(?:;|$)/,
  );
  const value = match?.[1];
  return value === "light" || value === "dark" || value === "system"
    ? value
    : null;
}

function writeCookie(theme: Theme): void {
  document.cookie = `${COOKIE_NAME}=${theme}; path=/; max-age=31536000; samesite=lax`;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function ThemeProvider({
  children,
  initialTheme = "system",
}: {
  children: ReactNode;
  initialTheme?: Theme;
}) {
  const getSnapshot = useCallback(
    () => readCookie() ?? initialTheme,
    [initialTheme],
  );
  const theme = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => initialTheme,
  );

  const setTheme = useCallback((next: Theme) => {
    writeCookie(next);
    applyTheme(next);
    emit();
  }, []);

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}
