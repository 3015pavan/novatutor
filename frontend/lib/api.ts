"use client";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export function apiUrl(path: string): string {
  if (/^https?:\/\//.test(path)) {
    return path;
  }

  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function apiFetchJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(path), init);
  const raw = await response.text();

  if (!response.ok) {
    throw new Error(raw || `Request failed with status ${response.status}`);
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(raw || "Server returned an invalid JSON response");
  }
}
