// One client for every /api call: same-origin, JSON, errors as ApiError.
import type { AuthConfig, Bookmark, ImportResult, MePayload, Profile, SavedCode, SharedCodeView, SharedListView } from "../shared/types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`/api${path}`, { ...init, headers, body, credentials: "same-origin" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string; message?: string }).error ?? (data as { message?: string }).message ?? `Request failed (${res.status})`);
  return data as T;
}

export const client = {
  authConfig: () => api<AuthConfig>("/auth-config"),
  me: () => api<MePayload>("/me"),
  codes: () => api<SavedCode[]>("/codes"),
  addCode: (label: string, url: string) => api<SavedCode>("/codes", { method: "POST", json: { label, url } }),
  editCode: (id: string, patch: { label?: string; url?: string }) => api<SavedCode>(`/codes/${encodeURIComponent(id)}`, { method: "PUT", json: patch }),
  deleteCode: (id: string) => api<{ ok: true }>(`/codes/${encodeURIComponent(id)}`, { method: "DELETE" }),
  shareCode: (id: string, patch: { name?: string; showName?: boolean }) => api<SavedCode>(`/codes/${encodeURIComponent(id)}/share`, { method: "PUT", json: patch }),
  unshareCode: (id: string) => api<SavedCode>(`/codes/${encodeURIComponent(id)}/share`, { method: "DELETE" }),
  sharedCode: (handle: string, name: string) => api<SharedCodeView>(`/share/${encodeURIComponent(handle)}/${encodeURIComponent(name)}`),
  sharedList: (handle: string) => api<SharedListView>(`/share/${encodeURIComponent(handle)}`),
  bookmarks: () => api<Bookmark[]>("/bookmarks"),
  addBookmark: (url: string, label: string) => api<Bookmark>("/bookmarks", { method: "POST", json: label ? { url, label } : { url } }),
  deleteBookmark: (id: string) => api<{ ok: true }>(`/bookmarks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  saveProfile: (patch: Partial<Profile>) => api<Profile>("/me/profile", { method: "PUT", json: patch }),
  importData: (data: unknown) => api<ImportResult>("/me/import", { method: "POST", json: data }),
  deleteAccount: () => api<{ ok: true }>("/me", { method: "DELETE", json: { confirm: "DELETE" } }),
  signInGoogle: async () => {
    const r = await api<{ url?: string }>("/auth/sign-in/social", { method: "POST", json: { provider: "google", callbackURL: "/" } });
    // Only ever follow a redirect to Google's own sign-in host.
    if (r.url && new URL(r.url).hostname === "accounts.google.com") window.location.href = r.url;
    else throw new ApiError(502, "Google sign-in didn't start. Try again.");
  },
  demo: () => api<{ ok: true }>("/demo-login", { method: "POST", json: {} }),
  signOut: () => api("/auth/sign-out", { method: "POST", json: {} }),
};
