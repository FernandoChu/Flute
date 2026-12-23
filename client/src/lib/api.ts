const API_BASE = "/api";

export class ApiError extends Error {
  code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

/** Build an ApiError from a failed response. */
export async function toApiError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null);
  return new ApiError(
    body?.error?.message || `Request failed: ${res.status}`,
    body?.error?.code,
  );
}

/** True when a monthly character limit blocked the request. */
export function isUsageLimitError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === "USAGE_LIMIT";
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const username = localStorage.getItem("username");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };

  if (username) {
    headers["x-username"] = username;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    throw await toApiError(res);
  }

  return res.json();
}
