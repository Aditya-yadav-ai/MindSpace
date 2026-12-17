/**
 * MindSpace Theme Management
 * Default: Deep Obsidian (#090D16 canvas, #111625 cards) with crisp Light Mode toggle.
 * Persists and synchronizes across Web & Extension via localStorage and chrome.storage.local.
 */
import { useEffect, useState } from "react";

export type Theme = "light" | "dark" | "system";

const STORAGE_KEY = "mindspace_theme";

export function getStoredTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") {
      return saved;
    }
  } catch {
    /* ignore */
  }
  return "dark";
}

export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme === "system") {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: light)").matches
    ) {
      return "light";
    }
    return "dark";
  }
  return theme;
}

export function applyTheme(theme: Theme): "light" | "dark" {
  const resolved = resolveTheme(theme);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    if (resolved === "dark") {
      root.classList.add("dark");
      root.style.colorScheme = "dark";
    } else {
      root.classList.remove("dark");
      root.style.colorScheme = "light";
    }
  }
  return resolved;
}

export function setStoredTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
    window.dispatchEvent(new CustomEvent("mindspace:theme", { detail: theme }));
  } catch {
    /* ignore */
  }
  if (typeof chrome !== "undefined" && chrome.storage?.local?.set) {
    try {
      void chrome.storage.local.set({ [STORAGE_KEY]: theme });
    } catch {
      /* ignore */
    }
  }
  applyTheme(theme);
}

/**
 * Reactive hook syncing theme state across tabs and extension sidepanel.
 */
export function useTheme() {
  const [theme, setThemeState] = useState<Theme>("dark");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("dark");

  useEffect(() => {
    const current = getStoredTheme();
    setThemeState(current);
    setResolvedTheme(applyTheme(current));

    if (typeof chrome !== "undefined" && chrome.storage?.local?.get) {
      chrome.storage.local.get([STORAGE_KEY], (res) => {
        const stored = res?.[STORAGE_KEY];
        if (stored === "light" || stored === "dark" || stored === "system") {
          setThemeState(stored);
          setResolvedTheme(applyTheme(stored));
          try {
            localStorage.setItem(STORAGE_KEY, stored);
          } catch {
            /* ignore */
          }
        }
      });
    }

    const onCustom = (e: Event) => {
      const next = (e as CustomEvent<Theme>).detail;
      if (next === "light" || next === "dark" || next === "system") {
        setThemeState(next);
        setResolvedTheme(applyTheme(next));
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (
        e.key === STORAGE_KEY &&
        (e.newValue === "light" || e.newValue === "dark" || e.newValue === "system")
      ) {
        setThemeState(e.newValue);
        setResolvedTheme(applyTheme(e.newValue));
      }
    };

    const onChromeStorage = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === "local" && changes[STORAGE_KEY]?.newValue) {
        const next = changes[STORAGE_KEY].newValue;
        if (next === "light" || next === "dark" || next === "system") {
          setThemeState(next);
          setResolvedTheme(applyTheme(next));
        }
      }
    };

    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onMedia = () => {
      if (getStoredTheme() === "system") {
        setResolvedTheme(applyTheme("system"));
      }
    };

    window.addEventListener("mindspace:theme", onCustom);
    window.addEventListener("storage", onStorage);
    chrome?.storage?.onChanged?.addListener?.(onChromeStorage);
    media.addEventListener("change", onMedia);

    return () => {
      window.removeEventListener("mindspace:theme", onCustom);
      window.removeEventListener("storage", onStorage);
      chrome?.storage?.onChanged?.removeListener?.(onChromeStorage);
      media.removeEventListener("change", onMedia);
    };
  }, []);

  const setTheme = (next: Theme) => {
    setThemeState(next);
    setStoredTheme(next);
    setResolvedTheme(resolveTheme(next));
  };

  const toggleTheme = () => {
    const next: Theme = resolvedTheme === "dark" ? "light" : "dark";
    setTheme(next);
  };

  return { theme, resolvedTheme, setTheme, toggleTheme };
}
