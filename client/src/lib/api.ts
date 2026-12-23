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

/** True when a monthly character limit blocked the request. */
export function isUsageLimitError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === "USAGE_LIMIT";
}

/** Send a request as the current user. Throws an ApiError if it fails. */
export async function apiRequest(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  // For FormData, the browser sets the content type itself
  if (!(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const username = localStorage.getItem("username");
  if (username) headers.set("x-username", username);

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(
      body?.error?.message || `Request failed: ${res.status}`,
      res.status,
      body?.error?.code,
    );
  }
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
