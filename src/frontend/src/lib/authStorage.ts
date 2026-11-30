// If localStorage is blocked, keep the existing session usable until reload.
// Appearance has its own key and does not depend on authentication.
const session = new Map<string, string | null>();

export const authStorage = {
  getItem(key: string) {
    if (session.has(key)) return session.get(key) ?? null;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
      session.delete(key);
    } catch {
      session.set(key, value);
    }
  },
  removeItem(key: string) {
    try {
      window.localStorage.removeItem(key);
      session.delete(key);
    } catch {
      session.set(key, null);
    }
  },
};
