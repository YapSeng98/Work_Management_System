/**
 * Dark or light (Lumen). The first paint is set by the head script in index.html, before any
 * module loads, so there's no flash of the wrong theme. Keep that script and pickTheme() in step:
 * the saved choice, else the device's (dark unless the device asks for light).
 */
export type Theme = "dark" | "light";

export const THEME_KEY = "dbrief_theme";
const BAR = { dark: "#05080F", light: "#E8EDF4" }; // the page colour (tokens.css --bg), for the browser's bars

export function pickTheme(saved: string | null, deviceLight: boolean): Theme {
  if (saved === "dark" || saved === "light") return saved;
  return deviceLight ? "light" : "dark";
}

export function savedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null; // storage blocked: follow the device
  }
}

const deviceLight = () => window.matchMedia("(prefers-color-scheme: light)").matches;

export function applyTheme(theme: Theme = pickTheme(savedTheme(), deviceLight())): Theme {
  document.documentElement.setAttribute("data-theme", theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[theme]);
  return theme;
}

export function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

/** Save a choice (it then wins over the device's setting) and show it. */
export function chooseTheme(theme: Theme): Theme {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // storage blocked: the choice lasts until the page is closed
  }
  return applyTheme(theme);
}

/** Until a choice is saved, follow the device when its setting changes. Returns a stop function. */
export function followDevice(onChange: (theme: Theme) => void): () => void {
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  const handle = () => {
    if (savedTheme() === "dark" || savedTheme() === "light") return;
    onChange(applyTheme(pickTheme(null, mq.matches)));
  };
  mq.addEventListener("change", handle);
  return () => mq.removeEventListener("change", handle);
}
