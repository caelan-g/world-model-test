// Dark mode = a `.dark` class on <html> (what shadcn's globals.css expects).
// Preference: an explicit choice saved in localStorage, otherwise the OS setting.

export const THEME_KEY = "theme"; // "light" | "dark" | absent (= follow system)

/**
 * Runs inline in <head> before the first paint (see app/layout.tsx), so a
 * dark-mode user never sees a flash of the light theme. Plain ES5, no imports:
 * it's injected as a string.
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light"}catch(_){}})()`;

export function applyTheme(dark: boolean) {
  const el = document.documentElement;
  el.classList.toggle("dark", dark);
  el.style.colorScheme = dark ? "dark" : "light"; // native controls + scrollbars
}
