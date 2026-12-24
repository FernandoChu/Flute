const STORAGE_KEY = "username";

/**
 * The name of the logged-in user, or null. It only decides which pages to show;
 * the server goes by the session cookie, which scripts can't read.
 */
export function getLoggedInUser(): string | null {
  return localStorage.getItem(STORAGE_KEY);
}

export function setLoggedInUser(username: string | null): void {
  if (username === getLoggedInUser()) return;
  if (username) localStorage.setItem(STORAGE_KEY, username);
  else localStorage.removeItem(STORAGE_KEY);
  // The browser only notifies other tabs
  window.dispatchEvent(new Event("storage"));
}

export function subscribeToLoggedInUser(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}
