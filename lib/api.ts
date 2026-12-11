const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, { ...init, credentials: "include", headers: { ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...init.headers } });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error?.message || "Something went wrong. Please try again.");
  }
  return response.status === 204 ? undefined as T : response.json();
}
