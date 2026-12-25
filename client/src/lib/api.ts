import { setLoggedInUser } from "./current-user";
import { setOffline } from "./offline/connection";

const API_BASE = "/api";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** True when the server couldn't be reached. */
export function isOfflineError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === "OFFLINE";
}

/** Called after anything but reading was changed on the server */
let onServerChange = () => {};
export function setServerChangeListener(listener: () => void) {
  onServerChange = listener;
}

/** A proxy gives these when it can't reach Flute */
const UNREACHABLE = [502, 503, 504];

const LIBRARY_CHANGES = /^\/(collections|lessons|words|settings\/dictionaries|tts\/generate|chats\/[^/]+\/lesson$)\b/;

/** True when a monthly character limit blocked the request. */
export function isUsageLimitError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === "USAGE_LIMIT";
}

/**
 * Send a request. The browser adds the session cookie. Throws an ApiError if
 * it fails.
 */
export async function apiRequest(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  // For FormData, the browser sets the content type itself
  if (!(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers }).catch(
    (err) => {
      if (options.signal?.aborted) throw err;
      return null;
    },
  );
  if (!res || UNREACHABLE.includes(res.status)) {
    setOffline(true);
    throw new ApiError("Can't reach Flute. Are you offline?", 0, "OFFLINE");
  }
  setOffline(false);
  if (!res.ok) {
    // The session has ended: go to the login page
    if (res.status === 401) setLoggedInUser(null);
    const body = await res.json().catch(() => null);
    throw new ApiError(
      body?.error?.message || `Request failed: ${res.status}`,
      res.status,
      body?.error?.code,
    );
  }
  if ((options.method ?? "GET") !== "GET" && LIBRARY_CHANGES.test(path))
    onServerChange();
  return res;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  return (await apiRequest(path, options)).json();
}

/** Upload one file as multipart form data. */
export function apiUpload<T>(path: string, field: string, file: File): Promise<T> {
  const body = new FormData();
  body.append(field, file);
  return apiFetch<T>(path, { method: "POST", body });
}
