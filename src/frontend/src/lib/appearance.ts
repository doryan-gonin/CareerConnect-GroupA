export const PALETTES = {
  plum: "CareerConnect Plum",
  harbor: "Harbor Blue",
  clay: "Terracotta",
} as const;

export const MODES = { light: "Light", dark: "Dark", system: "System" } as const;

type Palette = keyof typeof PALETTES;
type Mode = keyof typeof MODES;
type Preference = { palette: Palette; mode: Mode };

// The inline bootstrap in index.html uses this same key, defaults and attribute contract.
const storageKey = "careerconnect.appearance.v1";
const root = document.documentElement;
const system = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

export function isPalette(value: unknown): value is Palette {
  return typeof value === "string" && Object.hasOwn(PALETTES, value);
}

export function isMode(value: unknown): value is Mode {
  return typeof value === "string" && Object.hasOwn(MODES, value);
}

let preference: Preference = {
  palette: isPalette(root.dataset.palette) ? root.dataset.palette : "plum",
  mode: isMode(root.dataset.appearanceMode) ? root.dataset.appearanceMode : "system",
};
let snapshot = { ...preference, persistenceFailed: false };

function apply() {
  root.dataset.palette = preference.palette;
  root.dataset.appearanceMode = preference.mode;
  root.classList.toggle(
    "dark",
    preference.mode === "dark" || (preference.mode === "system" && system.matches),
  );
}

apply();
system.addEventListener("change", () => {
  if (preference.mode === "system") apply();
});

export function subscribeAppearance(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAppearance() {
  return snapshot;
}

export function setAppearance(change: Partial<Preference>) {
  preference = { ...preference, ...change };
  apply();
  let persistenceFailed = false;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(preference));
  } catch {
    persistenceFailed = true;
  }
  snapshot = { ...preference, persistenceFailed };
  for (const listener of listeners) listener();
}
