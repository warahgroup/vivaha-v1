/** Every call to the Vivaha API goes through here, so errors always have a plain-English message. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export async function api<T = unknown>(path: string, method: Method = "GET", body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body instanceof FormData ? headers : { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "offline", "No internet connection. Please check and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.error ?? data.code ?? "error"),
      String(data.message ?? "Something went wrong. Please try again."),
      data,
    );
  }
  return data as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body?: unknown) => api<T>(path, "POST", body ?? {});
export const patch = <T>(path: string, body: unknown) => api<T>(path, "PATCH", body);
export const put = <T>(path: string, body: unknown) => api<T>(path, "PUT", body);
export const del = <T>(path: string) => api<T>(path, "DELETE");

/** A message id the server uses to drop duplicates when the user taps twice or retries. */
export function newClientId() {
  return crypto.randomUUID();
}

// ---------- Shapes returned by the API ----------
export type User = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  phone: string | null;
  role: "user" | "admin";
  status: "active" | "blocked";
  consentGiven: boolean;
  chatPausedUntil: string | null;
};

export type ServiceStatus = { slug: string; name: string; status: string; label: string; hint: string };

export type Wedding = {
  id: string;
  brideName: string | null;
  groomName: string | null;
  weddingDate: string | null;
  venueText: string | null;
  guestCount: number | null;
  budgetBand: string | null;
  city: string;
  version: number;
};

/** A vendor as families see it: shown only as a card under a chat reply. Never a phone number. */
export type VendorCard = {
  id: string;
  name: string;
  area: string | null;
  about: string | null;
  budgetRange: string | null;
  serviceSlug: string;
  serviceName: string;
  isDemo: boolean;
  images: { id: string; url: string; caption: string | null }[];
};
export type Message = {
  id: string;
  role: "user" | "assistant" | "staff" | "system";
  text: string;
  status: string;
  createdAt: string;
  clientMsgId?: string;
  /** Main chat: the service chat Vivaha offers to move to (slug). */
  switchTo?: string;
  vendors?: VendorCard[];
};
